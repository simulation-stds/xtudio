use std::{
    cell::RefCell,
    collections::HashMap,
    process::{Child, Command},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex, RwLock, RwLockReadGuard, RwLockWriteGuard,
    },
};

static STORAGE_ACTIVITY: RwLock<()> = RwLock::new(());

pub(crate) fn storage_activity() -> Result<RwLockReadGuard<'static, ()>, String> {
    #[cfg(target_os = "linux")]
    if crate::linux_runtimes::automatic_storage_enabled() {
        return STORAGE_ACTIVITY
            .read()
            .map_err(|_| "Model storage is unavailable.".into());
    }
    STORAGE_ACTIVITY
        .try_read()
        .map_err(|_| "Models and runtimes are being moved.".into())
}

pub(crate) fn storage_maintenance() -> Result<RwLockWriteGuard<'static, ()>, String> {
    STORAGE_ACTIVITY
        .try_write()
        .map_err(|_| "Wait for active jobs to finish before moving models.".into())
}

static ACTIVE: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
thread_local! {
    static CURRENT: RefCell<Option<Job>> = const { RefCell::new(None) };
}

pub(crate) struct Job {
    id: String,
    cancelled: Arc<AtomicBool>,
}

impl Job {
    pub(crate) fn register(id: Option<String>) -> Result<Option<Self>, String> {
        let Some(id) = id else { return Ok(None) };
        if id.is_empty()
            || id.len() > 80
            || !id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        {
            return Err("Invalid job ID.".into());
        }
        let mut active = ACTIVE.lock().map_err(|error| error.to_string())?;
        if active.contains_key(&id) {
            return Err("This job is already running.".into());
        }
        let cancelled = Arc::new(AtomicBool::new(false));
        active.insert(id.clone(), cancelled.clone());
        Ok(Some(Self { id, cancelled }))
    }

    pub(crate) fn id(&self) -> &str {
        &self.id
    }

    pub(crate) fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        if let Ok(mut active) = ACTIVE.lock() {
            active.remove(&self.id);
        }
    }
}

pub(crate) fn scoped<T>(job: Option<Job>, work: impl FnOnce() -> T) -> T {
    struct Restore(Option<Job>);
    impl Drop for Restore {
        fn drop(&mut self) {
            CURRENT.with(|current| current.replace(self.0.take()));
        }
    }
    let previous = CURRENT.with(|current| current.replace(job));
    let _restore = Restore(previous);
    work()
}

pub(crate) async fn spawn<T: Send + 'static>(
    id: Option<String>,
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let job = Job::register(id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let _storage = storage_activity()?;
        scoped(job, work)
    })
    .await
    .map_err(|error| error.to_string())?
}

pub(crate) fn current_id() -> Option<String> {
    CURRENT.with(|current| current.borrow().as_ref().map(|job| job.id.clone()))
}

pub(crate) fn reset_legacy(flag: &AtomicBool) {
    CURRENT.with(|current| {
        if current.borrow().is_none() {
            flag.store(false, Ordering::SeqCst);
        }
    });
}

pub(crate) fn cancelled(legacy: &AtomicBool) -> bool {
    CURRENT.with(|current| {
        current
            .borrow()
            .as_ref()
            .map_or_else(|| legacy.load(Ordering::SeqCst), Job::is_cancelled)
    })
}

pub(crate) fn check_cancelled(legacy: &AtomicBool) -> Result<(), String> {
    if cancelled(legacy) {
        return Err("Job cancelled.".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) fn cancel_job(job_id: String) -> Result<bool, String> {
    let active = ACTIVE.lock().map_err(|error| error.to_string())?;
    if let Some(flag) = active.get(&job_id) {
        flag.store(true, Ordering::Release);
        Ok(true)
    } else {
        Ok(false)
    }
}

pub(crate) fn isolate_process(command: &mut Command) {
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    #[cfg(not(unix))]
    let _ = command;
}

// Terminate subprocesses belonging to this encoder/runner before reaping it.
pub(crate) fn stop_process(child: &mut Child) {
    #[cfg(unix)]
    let _ = Command::new("kill")
        .args(["-KILL", "--"])
        .arg(format!("-{}", child.id()))
        .status();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = Command::new("taskkill")
            .creation_flags(0x08000000)
            .args(["/F", "/T", "/PID"])
            .arg(child.id().to_string())
            .output();
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancelling_one_worker_does_not_cancel_or_reset_another() {
        let first = Job::register(Some("first-worker".into())).unwrap();
        let other = Job::register(Some("other-worker".into())).unwrap();
        assert!(Job::register(Some("other-worker".into())).is_err());
        assert!(cancel_job("first-worker".into()).unwrap());
        let legacy = AtomicBool::new(true);
        scoped(other, || assert!(!cancelled(&legacy)));
        scoped(first, || {
            reset_legacy(&legacy);
            assert!(check_cancelled(&legacy).is_err());
        });
        assert!(!cancel_job("first-worker".into()).unwrap());
        assert!(!cancel_job("other-worker".into()).unwrap());
    }
}
