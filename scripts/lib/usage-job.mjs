export const label = "com.todd.streamdeckcodex.usage-helper";

export function usageJob(helper) {
  return {
    Label: label,
    ProgramArguments: [process.execPath, helper],
    RunAtLoad: true,
    StartInterval: 60,
    ProcessType: "Background",
  };
}
