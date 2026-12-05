import { useState } from "react";

type MustHaveTab = "tools" | "runtimes";
type GeneralTab = "folders" | "devices" | "interface";

export function useSettingsState() {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [audioTab, setAudioTab] = useState("editing");
  const [settingsTab, setSettingsTab] = useState("general");
  const [mustHaveTab, setMustHaveTab] = useState<MustHaveTab>("tools");
  const [generalTab, setGeneralTab] = useState<GeneralTab>("interface");
  const [expandedTool, setExpandedTool] = useState("");
  const [requestedTool, setRequestedTool] = useState<{ family: string; title: string } | null>(null);

  function openToolSettings(tab: string, family: string, title: string) {
    setSettingsTab(tab);
    setIsSettingsOpen(true);
    setRequestedTool({ family, title });
  }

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
    audioTab,
    setAudioTab,
    mustHaveTab,
    generalTab,
    expandedTool,
    setIsSettingsOpen,
    setSettingsTab,
    setExpandedTool,
    selectGeneralTab,
    requestedTool,
    setRequestedTool,
    openToolSettings,
    selectMustHaveTab,
  };
}
