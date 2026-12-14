(function (root) {
  const projectId = "pc-challenge-7245a";

  function select(config, location) {
    const requested = new URLSearchParams(location.search).get("emulator") === "1";
    const local = ["localhost","127.0.0.1","[::1]"].includes(location.hostname);
    const emulator = local && requested;
    if (requested && !local) throw new Error("エミュレータはローカルでのみ利用できます。");
    if (!config || ![config.apiKey,config.authDomain,config.appId].every(value =>
      typeof value === "string" && value.trim())) throw new Error("専用FirebaseのWeb設定が必要です。");
    if (emulator ? !/^demo-[a-z0-9-]+$/.test(config.projectId) : config.projectId !== projectId) {
      throw new Error("許可されていないFirebaseプロジェクトです。");
    }
    return {config,emulator};
  }

  root.MathPracticeFirebaseTarget = {select};
  if (typeof module !== "undefined") module.exports = {select};
})(typeof window !== "undefined" ? window : globalThis);
