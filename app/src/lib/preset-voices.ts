// Qwen3-TTS CustomVoice model card speaker descriptions.
const presetVoiceGender = {
  Ryan: "male", Aiden: "male", Uncle_Fu: "male", Dylan: "male", Eric: "male",
  Vivian: "female", Serena: "female", Ono_Anna: "female", Sohee: "female",
} as const;

export function voicePreset(id: string) {
  return {
    id,
    name: id.replace(/_/g, " "),
    gender: presetVoiceGender[id as keyof typeof presetVoiceGender] as "male" | "female" | undefined,
  };
}
