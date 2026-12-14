(function (root) {
  const projectId = "pc-challenge-7245a";
  const appId = "1:934399403639:web:244676621ff6c0da72c872";
  const authDomain = projectId+".firebaseapp.com";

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
    if (!emulator && (config.appId !== appId || config.authDomain !== authDomain)) {
      throw new Error("登録済みの専用Firebase Webアプリと設定が一致しません。");
    }
    return {config,emulator};
  }

  root.MathPracticeFirebaseTarget = {select};
  if (typeof module !== "undefined") module.exports = {select};
})(typeof window !== "undefined" ? window : globalThis);
