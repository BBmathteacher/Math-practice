(function (root) {
  async function save(ref, record, {retry = false, isCurrent = () => true, timeoutMs = 12000} = {}) {
    const assertCurrent = () => {
      if (!isCurrent()) throw new Error("回答のセッションが変更されました");
    };
    async function bounded(operation) {
      let timer;
      try {
        return await Promise.race([
          operation,
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error("回答保存の確認がタイムアウトしました")), timeoutMs);
          }),
        ]);
      } finally { clearTimeout(timer); }
    }
    async function getServer() {
      assertCurrent();
      const snapshot = await bounded(ref.get({source: "server"}));
      assertCurrent();
      if (snapshot.metadata?.fromCache || snapshot.metadata?.hasPendingWrites) {
        throw new Error("回答をサーバーで確認できません");
      }
      return snapshot;
    }
    assertCurrent();
    let snapshot = retry ? await getServer() : null;
    if (!snapshot?.exists) {
      assertCurrent();
      await bounded(ref.set(record, {merge: true}));
      snapshot = await getServer();
    }
    const stored = snapshot.exists ? snapshot.data() : null;
    if (!stored || !Number.isFinite(stored.createdAt?.toMillis?.()) ||
        Object.entries(record).some(([key, value]) => key !== "createdAt" && stored[key] !== value)) {
      throw new Error("保存された回答が一致しません");
    }
    return stored;
  }
  root.MathPracticeAnswerSave = {save};
  if (typeof module !== "undefined") module.exports = {save};
})(typeof window !== "undefined" ? window : globalThis);
