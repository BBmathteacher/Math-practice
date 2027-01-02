(() => {
  const config = window.MATH_PRACTICE_FIREBASE_CONFIG;
  const status = document.getElementById("save-status");
  const dialog = document.getElementById("auth-dialog");
  const form = document.getElementById("auth-form");
  const errorBox = document.getElementById("auth-error");
  const submit = document.getElementById("auth-submit");
  const modeLabel = document.getElementById("auth-mode-label");
  let requestedRole = "student";
  let mode = "login";
  let auth = null, db = null, currentUser = null;
  let resolveReady; const authReady=new Promise(resolve=>{resolveReady=resolve;});

  // One listener serves both the check at sign-in and the later watch: a get() followed by a listener on the same
  // document is billed twice. first = the server's first answer; attach() receives that answer and every later one.
  const FIRST_ANSWER_MS = 15000;
  function follow(ref) {
    let last = null, next = null, fail = null, failed = null, settle, timer;
    const first = new Promise((resolve, reject) => { settle = {resolve, reject}; });
    first.catch(() => {});
    const stop = ref.onSnapshot({includeMetadataChanges:true}, snapshot => {
      if (snapshot.metadata.fromCache) { next?.(snapshot); return; }
      last = snapshot; clearTimeout(timer); settle.resolve(snapshot); next?.(snapshot);
    }, error => { failed = error; clearTimeout(timer); settle.reject(error); fail?.(error); });
    timer = setTimeout(() => { settle.reject(Object.assign(new Error("通信できませんでした。接続を確認してもう一度お試しください。"), {code:"unavailable"})); }, FIRST_ANSWER_MS);
    return {first, attach(onNext, onError) { next = onNext; fail = onError; if (failed) onError(failed); else if (last) onNext(last); },
      stop() { clearTimeout(timer); settle.reject(Object.assign(new Error("中断しました。"), {code:"cancelled"})); next = fail = null; stop(); }};
  }

  // Remove personal growth caches even if the lazy growth module has not loaded.
  function clearGrowthCache({stop = false} = {}) {
    if (stop) window.MathGrowthStore?.clear();
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const key = localStorage.key(i); if (key?.startsWith("mp-growth-v2:")) localStorage.removeItem(key); } } catch {}
  }

  let stopAccessWatch = () => {};
  function watchAccess(user, profile, access, gate) {
    stopAccessWatch();
    let active = true;
    const unwatch = [];
    function revoke() {
      if (!active || auth.currentUser?.uid !== user.uid) return;
      stopAccessWatch();
      window.mathPracticeProfile = null;
      window.dispatchEvent(new Event("mathpractice-access-revoked"));
    }
    stopAccessWatch = () => {
      active = false;
      unwatch.forEach(stop=>stop());
    };
    unwatch.push(()=>access.stop(), ()=>gate?.stop());
    access.attach(snapshot=>{
      const record = snapshot.data();
      if (!snapshot.metadata.fromCache && (record?.status !== "approved" || record.role !== profile.role)) revoke();
    },revoke);
    gate?.attach(snapshot=>{
      if (snapshot.metadata.fromCache) return;
      window.mathPracticeGate = snapshot.data() || {};
      window.dispatchEvent(new Event("mathpractice-gate"));
      if (window.mathPracticeGate.paused === true) revoke();
    },revoke);
  }

  // A pending student keeps this screen open; the app starts by itself once the teacher approves.
  // If the application is withdrawn by the teacher, the application form opens again.
  let stopWaiting = () => {};
  function waitForApproval(user, access, role) {
    stopWaiting();
    const unsubscribe = access.onSnapshot(snapshot => {
      if (auth.currentUser?.uid !== user.uid) { stopWaiting(); return; }
      if (snapshot.metadata.fromCache || snapshot.data()?.status === "pending") return;
      stopWaiting();
      verifyRoleAndEnter(role);
    }, () => {});
    stopWaiting = () => { unsubscribe(); stopWaiting = () => {}; };
  }
  function showWaiting(role, text) {
    if (!dialog.open) openAuth(role);
    errorBox.textContent = text;
    errorBox.classList.remove("hidden");
    errorBox.classList.add("is-waiting");
  }

  function setStatus(message, good = false) {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = good ? "connected" : "pending";
  }
  function showError(error) {
    const messages = {
      "auth/invalid-credential": "メールアドレスまたはパスワードを確認してください。",
      "auth/email-already-in-use": "このメールアドレスは既に登録されています。",
      "auth/weak-password": "パスワードは6文字以上にしてください。",
      "auth/invalid-email": "メールアドレスの形式を確認してください。",
      "auth/too-many-requests": "試行回数が多すぎます。少し時間をおいてください。",
      "permission-denied": "Firestoreのアクセス権限がありません。管理者によるルール設定が必要です。",
      "auth/popup-blocked": "ログイン用の小さな画面（ポップアップ）が開けませんでした。もう一度「Googleでログイン」を押してください。続く場合はブラウザのポップアップ許可を確認してください。",
      "auth/popup-closed-by-user": "ログイン画面が閉じられました。ログイン画面に「missing initial state」と表示された場合は、下の案内に従って通常のブラウザで開き直してください。",
      "auth/cancelled-popup-request": "ログインを処理中です。少し待ってからもう一度押してください。",
      "auth/network-request-failed": "通信できませんでした。接続を確認してもう一度お試しください。",
      "auth/web-storage-unsupported": "このブラウザの設定ではログイン情報を保存できません。通常のブラウザ（Chrome・Safari・Edge）で開いてください。",
      "auth/operation-not-supported-in-this-environment": "このアプリ内ブラウザではGoogleログインを使えません。通常のブラウザで開いてください。",
      "auth/unauthorized-domain": "このアドレスからはログインできません。管理者に連絡してください。"
    };
    const text = messages[error.code] || ("認証エラー：" + (error.message || error.code || "不明なエラー"));
    errorBox.textContent = text;
    errorBox.classList.remove("hidden", "is-waiting");
    // Storage-partitioned or embedded browsers lose the sign-in state ("missing initial state").
    if (/initial state|popup-closed|web-storage|not-supported|popup-blocked/i.test(String(error.code) + String(error.message))) showBrowserHelp();
  }
  // In-app browsers (LINE, Instagram, Facebook, Google app, Classroom/Teams webviews) keep the sign-in
  // page and this app in separate storage, which ends Google sign-in with "missing initial state".
  const ua = navigator.userAgent || "";
  const embedded = /Line\/|FBAN|FBAV|Instagram|GSA\/|; wv\)|MicroMessenger|Teams\//i.test(ua);
  const browserHelp = document.createElement("div");
  browserHelp.className = "auth-help";
  browserHelp.hidden = true;
  function showBrowserHelp() {
    const copy = document.createElement("button");
    copy.type = "button"; copy.className = "secondary-button compact"; copy.textContent = "このページのアドレスをコピー";
    copy.onclick = async () => {
      const url = location.origin + location.pathname + location.search;
      try { await navigator.clipboard.writeText(url); copy.textContent = "コピーしました"; } catch { prompt("このアドレスをブラウザに貼り付けてください", url); }
    };
    const tips = document.createElement("ul");
    for (const line of [
      "Chrome・Safari・Edge など通常のブラウザでこのページを開いてください（アプリ内ブラウザでは失敗することがあります）。",
      "シークレット（プライベート）ウィンドウではなく通常のウィンドウで開いてください。",
      "ログイン用の画面は閉じずに、Googleアカウントの選択まで同じ画面で進めてください。",
      "学校の端末の設定を変更する必要はありません。続く場合は担当の先生に端末名を伝えてください。"]) {
      const li = document.createElement("li"); li.textContent = line; tips.append(li);
    }
    const title = document.createElement("strong");
    title.textContent = "ログインできないとき";
    browserHelp.replaceChildren(title, tips, copy);
    browserHelp.hidden = false;
  }
  const googleButton=document.createElement("button");
  googleButton.type="button";googleButton.textContent="Googleでログイン";googleButton.hidden=true;submit.after(googleButton);
  googleButton.after(browserHelp);
  let passwordAllowed = false;
  function openAuth(role) {
    googleButton.hidden=false;
    googleButton.className="primary-button auth-submit";
    for (const el of form.querySelectorAll("label,#auth-submit,#auth-signup,#auth-mode-label")) el.hidden = !passwordAllowed;
    requestedRole = role;
    mode = "login";
    form.reset();
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
    browserHelp.hidden = true;
    if (embedded) showBrowserHelp();
    document.getElementById("auth-role").textContent = role === "admin" ? "管理者ログイン" : role === "teacher" ? "教員ログイン" : "生徒ログイン";
    document.getElementById("auth-signup").classList.toggle("hidden", role !== "student" || !passwordAllowed);
    for (const input of form.querySelectorAll("input")) input.required = passwordAllowed;
    modeLabel.textContent = "ログイン";
    submit.textContent = "ログイン";
    dialog.showModal();
  }
  function setMode(next) {
    mode = next;
    modeLabel.textContent = mode === "signup" ? "生徒アカウント作成" : "ログイン";
    submit.textContent = mode === "signup" ? "アカウントを作成" : "ログイン";
    document.getElementById("auth-signup").textContent = mode === "signup" ? "ログインに戻る" : "新規登録（生徒）";
    errorBox.classList.add("hidden");
  }

  try {
    const target = window.MathPracticeFirebaseTarget.select(config,location);
    if (!window.firebase) throw new Error("Firebase SDKが読み込まれていません。");
    const name = "math-practice";
    const app = firebase.apps.find(candidate=>candidate.name===name) || firebase.initializeApp(target.config,name);
    if (app.options.projectId !== target.config.projectId || app.options.appId !== target.config.appId ||
        app.options.apiKey !== target.config.apiKey || app.options.authDomain !== target.config.authDomain) {
      throw new Error("既存のFirebase接続が専用Webアプリと一致しません。");
    }
    auth = firebase.auth(app);
    db = firebase.firestore(app);
    passwordAllowed = target.emulator;
    if (target.emulator) {
      auth.useEmulator("http://127.0.0.1:9099", {disableWarnings: true});
      db.useEmulator("127.0.0.1", 8080);
    }
    window.mathPracticeFirebase = { auth, db };
    setStatus("ログイン準備完了", true);
    auth.onAuthStateChanged(async user => {
      currentUser = user;
      stopWaiting();
      resolveReady();
      document.getElementById("auth-logout").hidden=!user;
      window.mathPracticeUser = user;
      window.mathPracticeProfile = null;
      document.getElementById("admin-mode-card").hidden=false;
      if (!user) { clearGrowthCache(); stopAccessWatch(); setStatus("ログインしていません"); return; }
      setStatus("ログイン済み・利用モードを選択してください", true);
    });
  } catch (e) {
    setStatus("接続できません（お試しモード）");
    console.warn("[Math Practice Firebase]", e);
  }

  document.addEventListener("click", async event => {
    const roleButton = event.target.closest("[data-role]");
    if (roleButton && auth) {
      if (window.mathPracticeAuthBypass) { window.mathPracticeAuthBypass = false; return; }
      event.preventDefault();
      event.stopImmediatePropagation();
      const role = roleButton.dataset.role;
      await authReady;
      if (auth.currentUser) { currentUser=auth.currentUser; verifyRoleAndEnter(role); } else openAuth(role);
    }
  }, true);

  async function verifyRoleAndEnter(role) {
    const user = auth.currentUser;
    if (!user) return;
    let watch = null, gateWatch = null, entered = false;
    try {
      const provider = (await user.getIdTokenResult()).signInProvider;
      if (user.isAnonymous || !["google.com","password"].includes(provider)) {
        throw new Error("Googleまたはメールアカウントでログインしてください。");
      }
      const access = db.collection("mpAccess").doc(user.uid);
      watch = follow(access); // while another screen is open its own watch goes on; the SDK shares one server listener
      let snap = await watch.first;
      const studentSession = role === "student";
      if (!snap.exists && studentSession) {
        // Sign-in alone never grants access: the student submits name, class and number for review.
        watch.stop(); watch = null;
        dialog.close();
        const submitted = await window.MathPracticeAccount.apply(db, user);
        if (!submitted || auth.currentUser?.uid !== user.uid) return;
        watch = follow(access);
        snap = await watch.first;
      }
      if (auth.currentUser?.uid !== user.uid) return;
      const profile = snap.exists ? snap.data() : null;
      if (profile?.status === "pending" && studentSession) {
        showWaiting(role, "申請を受け付けました（" + profile.number + "番 " + profile.name + "）。先生が承認すると自動で始まります。この画面のままお待ちください。");
        waitForApproval(user, access, role);
        return;
      }
      if (!profile || profile.status !== "approved") {
        const messages = {
          suspended: "利用停止中です。担当の先生に確認してください。",
          graduated: "このアカウントは卒業・年度終了の扱いです。担当の先生に確認してください。",
          pending: "利用申請を受け付けました。担当の先生の承認をお待ちください。"
        };
        const detail = profile?.classId ? "（申請内容："+profile.classId+" "+profile.number+"番）" : "";
        throw new Error((messages[profile?.status] || (studentSession ? "利用承認をお待ちください。"
          : "教員・管理者の権限は管理者が登録します。登録済みのGoogleアカウントでログインしてください。")) + detail);
      }
      // A teacher or administrator may open the student screen to try it; answers are not saved (preview).
      const preview = studentSession && ["admin","teacher"].includes(profile.role);
      const canEnter = role === "student" ? (profile.role === "student" || preview) && studentSession
        : role === "teacher" ? ["admin","teacher"].includes(profile.role) : profile.role === "admin";
      if (!canEnter) throw new Error("選択した画面の利用権限がありません。");
      if (profile.role !== "admin") {
        gateWatch = follow(db.collection("mpSettings").doc("access"));
        if ((await gateWatch.first).data()?.paused === true) throw new Error("現在は緊急停止中です。");
      }
      if (auth.currentUser?.uid !== user.uid) return;
      entered = true;
      watchAccess(user,profile,watch,gateWatch);
      window.mathPracticeProfile = profile;
      window.dispatchEvent(new CustomEvent("mathpractice-authenticated", {detail:{user,profile,viewRole:role,preview}}));
      dialog.close();
    } catch (error) {
      if (!dialog.open) openAuth(role);
      showError(error);
    } finally {
      if (!entered) { watch?.stop(); gateWatch?.stop(); }
    }
  }

  googleButton.addEventListener("click",async()=>{
    if(!auth||!db)return;
    googleButton.disabled=submit.disabled=true;
    try{
      // Popup sign-in (not redirect): the redirect flow keeps its state in sessionStorage of the sign-in
      // domain, which partitioned or embedded browsers lose ("missing initial state").
      await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(()=>{});
      const provider=new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({prompt:"select_account"});
      const credential=await auth.signInWithPopup(provider);
      currentUser=credential.user;
      await verifyRoleAndEnter(requestedRole);
    }catch(e){showError(e);}finally{googleButton.disabled=submit.disabled=false;}
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!auth || !db) { showError(new Error("Firebaseに接続できません。設定を確認してください。")); return; }
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;
    errorBox.classList.add("hidden");
    submit.disabled = true;
    try {
      await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      let credential;
      if (mode === "signup") {
        if (requestedRole !== "student") throw new Error("教員アカウントは管理者が登録してください。");
        credential = await auth.createUserWithEmailAndPassword(email, password);
      } else {
        credential = await auth.signInWithEmailAndPassword(email, password);
      }
      currentUser = credential.user;
      await verifyRoleAndEnter(requestedRole);
    } catch (e) { showError(e); }
    finally { submit.disabled = false; }
  });

  document.getElementById("auth-signup").addEventListener("click", () => setMode(mode === "login" ? "signup" : "login"));
  document.getElementById("auth-close").addEventListener("click", () => dialog.close());
  document.getElementById("auth-logout")?.addEventListener("click", async () => {
    // Unsent answers are sent first; if some remain the student decides (they stay on this device).
    if (window.mathPracticeBeforeLogout && !(await window.mathPracticeBeforeLogout())) return;
    window.mathPracticeSigningOut = true;
    clearGrowthCache({stop: true});
    window.MathPracticeHistoryCache?.clearAll();await window.MathPracticeQuestionSource?.clear(undefined,{keepPages:true});
    if (auth) await auth.signOut();
    clearGrowthCache();
    window.MathPracticeHistoryCache?.clearAll(); // an answer from the server may have been stored again meanwhile
    location.reload();
  });
})();