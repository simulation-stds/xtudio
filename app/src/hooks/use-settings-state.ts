import { useEffect, useState } from "react";

type MustHaveTab = "tools" | "environments" | "gpu";
type GeneralTab = "folders" | "devices" | "interface";

export function useSettingsState() {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState("general");
  const [mustHaveTab, setMustHaveTab] = useState<MustHaveTab>("tools");
  const [generalTab, setGeneralTab] = useState<GeneralTab>("interface");
  const [expandedTool, setExpandedTool] = useState("");

  useEffect(() => {
    if (isSettingsOpen) {
      setExpandedTool("");
    }
  }, [isSettingsOpen, settingsTab]);

  function selectMustHaveTab(tab: MustHaveTab) {
    setMustHaveTab(tab);
    setExpandedTool("");
  }

  function selectGeneralTab(tab: GeneralTab) {
    setGeneralTab(tab);
  }

  return {
    isSettingsOpen,
    settingsTab,
    mustHaveTab,
    generalTab,
    expandedTool,
    setIsSettingsOpen,
    setSettingsTab,
    setExpandedTool,
    selectGeneralTab,
    selectMustHaveTab,
  };
}
