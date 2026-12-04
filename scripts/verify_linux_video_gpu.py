#!/usr/bin/env python3
"""Tiny, explicit NVIDIA smoke tests. Uses prepared runtimes and public test fixtures.

Does not install packages, change runtime selections, or disable model/safety checks.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import threading
import time

FACE_RUNNER = r'''
import json, os, runpy, sys, weakref
from pathlib import Path
import onnxruntime as ort
ort.preload_dlls()
profiles=Path(os.environ['XTUDIO_GPU_PROFILES']); profiles.mkdir(parents=True,exist_ok=True)
original=ort.InferenceSession
sessions=weakref.WeakSet()
def traced(model,*args,**kwargs):
    options=kwargs.pop('sess_options',None) or ort.SessionOptions()
    options.intra_op_num_threads=1
    options.inter_op_num_threads=1
    options.enable_profiling=True
    options.profile_file_prefix=str(profiles/Path(model).stem)
    session=original(model,*args,sess_options=options,**kwargs)
    sessions.add(session)
    print('XTUDIO_SESSION:'+json.dumps({'model':str(model),'providers':session.get_providers()}),flush=True)
    return session
ort.InferenceSession=traced
from facefusion.processors.modules import face_swapper
swap=face_swapper.swap_face
swaps=0
def counted(*args,**kwargs):
    global swaps
    result=swap(*args,**kwargs)
    swaps+=1
    return result
face_swapper.swap_face=counted
sys.argv[0]='facefusion.py'
try:
    runpy.run_path('facefusion.py',run_name='__main__')
finally:
    for session in list(sessions):
        session.end_profiling()
    Path(os.environ['XTUDIO_GPU_SWAPS']).write_text(json.dumps({'swapped_faces':swaps}))
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rife-package', type=Path, required=True)
    parser.add_argument('--vulkan-device', default='1', help='NVIDIA index from RIFE/Vulkan, not nvidia-smi')
    parser.add_argument('--face-python', type=Path, required=True)
    parser.add_argument('--face-repo', type=Path, required=True)
    parser.add_argument('--source-face', type=Path, required=True)
    parser.add_argument('--target-video', type=Path, required=True)
    parser.add_argument('--output-dir', type=Path, required=True)
    args = parser.parse_args()
    out = args.output_dir.resolve()
    out.mkdir(parents=True, exist_ok=True)
    report = {'settings': {'rife': '32x32, 2 frames, 2x, 1:1:1, no TTA/UHD',
                           'faceswap': '1 second, 2 FPS, inswapper_128_fp16, 128x128, swap only, one worker, strict memory'}}
    report['nvidia_hardware'] = subprocess.run(['nvidia-smi','--query-gpu=index,name,driver_version,memory.total','--format=csv,noheader'],capture_output=True,text=True,check=True).stdout.strip()
    stop = threading.Event()
    memory = []

    def monitor():
        while not stop.is_set():
            value = subprocess.run(['nvidia-smi', '--query-gpu=memory.used', '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=5)
            if value.returncode == 0:
                memory.extend(int(n.strip()) for n in value.stdout.splitlines())
            stop.wait(0.5)

    def run(name, command, cwd=None, env=None):
        print(name, flush=True)
        start = time.monotonic()
        with (out / (name + '.log')).open('w') as log:
            result = subprocess.run([str(x) for x in command], cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=600)
        if result.returncode:
            raise RuntimeError(f'{name} failed ({result.returncode}): see {out / (name + ".log")}')
        report[name + '_seconds'] = round(time.monotonic() - start, 3)

    def probe(path):
        value = subprocess.run(['ffprobe', '-v', 'error', '-show_streams', '-show_format', '-of', 'json', str(path)], capture_output=True, check=True)
        return json.loads(value.stdout)

    thread = threading.Thread(target=monitor, daemon=True)
    thread.start()
    try:
        input_dir = out / 'rife-input'
        frame_dir = out / 'rife-frames'
        input_dir.mkdir(exist_ok=True)
        frame_dir.mkdir(exist_ok=True)
        run('rife-input', ['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=32x32:r=2', '-frames:v', '2', '-threads', '1', '-y', input_dir / 'frame_%08d.png'])
        run('rife-nvidia', [args.rife_package / 'rife-ncnn-vulkan', '-i', input_dir, '-o', frame_dir,
                            '-m', args.rife_package / 'rife-v4.6', '-g', args.vulkan_device, '-j', '1:1:1', '-f', '%08d.png'])
        assert '['+args.vulkan_device+' NVIDIA' in (out/'rife-nvidia.log').read_text(), 'Selected Vulkan device is not NVIDIA'
        assert len(list(frame_dir.glob('*.png'))) == 4
        run('rife-export', ['ffmpeg', '-v', 'error', '-framerate', '4', '-i', frame_dir / '%08d.png', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-pix_fmt', 'yuv420p', '-y', out / 'rife-nvidia.mp4'])
        report['rife_output'] = probe(out / 'rife-nvidia.mp4')
        assert report['rife_output']['streams'][0]['nb_frames'] == '4'
        assert abs(float(report['rife_output']['format']['duration']) - 1) < 0.05
        run('face-input', ['ffmpeg', '-v', 'error', '-i', args.target_video, '-vf', 'fps=2', '-t', '1', '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '28', '-an', '-y', out / 'face-input.mp4'])
        env = os.environ.copy()
        env.update({'OMP_NUM_THREADS':'1','OPENBLAS_NUM_THREADS':'1','MKL_NUM_THREADS':'1'})
        env['XTUDIO_GPU_PROFILES'] = str(out / 'profiles')
        env['XTUDIO_GPU_SWAPS'] = str(out / 'swaps.json')
        run('faceswap-nvidia', [args.face_python, '-c', FACE_RUNNER, 'headless-run',
            '--source-paths', args.source_face, '--target-path', out / 'face-input.mp4', '--output-path', out / 'faceswap-nvidia.mp4',
            '--temp-path', out / 'face-temp', '--jobs-path', out / 'face-jobs',
            '--processors', 'face_swapper', '--execution-providers', 'cuda', '--execution-device-id', '0',
            '--execution-thread-count', '1', '--execution-queue-count', '1', '--video-memory-strategy', 'strict',
            '--face-selector-mode', 'one', '--face-swapper-model', 'inswapper_128_fp16', '--face-swapper-pixel-boost', '128x128',
            '--face-parser-model', 'bisenet_resnet_18', '--face-mask-types', 'box',
            '--output-video-preset', 'ultrafast', '--output-video-quality', '40', '--output-video-fps', '2'], args.face_repo, env)
        report['faceswap_output'] = probe(out / 'faceswap-nvidia.mp4')
        video = next(s for s in report['faceswap_output']['streams'] if s['codec_type'] == 'video')
        assert video['nb_frames'] == '2'
        assert abs(float(report['faceswap_output']['format']['duration']) - 1) < 0.05
        report.update(json.loads((out / 'swaps.json').read_text()))
        assert report['swapped_faces'] >= 2, 'The pipeline did not actually swap the target faces'
        counts = {}
        for profile in (out / 'profiles').glob('*.json'):
            for event in json.loads(profile.read_text()):
                provider = event.get('args', {}).get('provider')
                if provider:
                    key = profile.name.split('_202')[0] + ':' + provider
                    counts[key] = counts.get(key, 0) + 1
        report['profile_kernel_counts'] = counts
        assert any('inswapper' in key and 'CUDAExecutionProvider' in key for key in counts), 'No profiled CUDA face-swap kernels'
        run('export-frame', ['ffmpeg', '-v', 'error', '-i', out / 'faceswap-nvidia.mp4', '-frames:v', '1', '-y', out / 'faceswap-frame.png'])
        report['passed'] = True
    finally:
        stop.set()
        thread.join(timeout=3)
        report['peak_gpu_memory_mib'] = max(memory, default=None)
        (out / 'report.json').write_text(json.dumps(report, indent=2))
    print(json.dumps({key: report[key] for key in ['passed', 'swapped_faces', 'peak_gpu_memory_mib', 'profile_kernel_counts']}, indent=2))


if __name__ == '__main__':
    main()
