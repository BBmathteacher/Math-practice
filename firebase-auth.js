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
      "permission-denied": "Firestoreのアクセス権限がありません。管理者によるルール設定が必要です。"
    };
    errorBox.textContent = messages[error.code] || ("認証エラー：" + (error.message || error.code || "不明なエラー"));
    errorBox.classList.remove("hidden");
  }
  const googleButton=document.createElement("button");
  googleButton.type="button";googleButton.textContent="Googleでログイン（教員・管理者）";googleButton.hidden=true;submit.after(googleButton);
  function openAuth(role) {
    googleButton.hidden=false;
    requestedRole = role;
    mode = "login";
    form.reset();
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
    document.getElementById("auth-role").textContent = role === "admin" ? "管理者ログイン" : role === "teacher" ? "教員ログイン" : "生徒ログイン";
    document.getElementById("auth-signup").classList.toggle("hidden", role !== "student");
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
    if (!config || !window.firebase) throw new Error("Firebase設定またはSDKが読み込まれていません。");
    const app = firebase.apps.length ? firebase.app() : firebase.initializeApp(config);
    auth = firebase.auth(app);
    db = firebase.firestore(app);
    // Local test environment only: Firebase emulators on this machine (never used on a public host).
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get("emulator") === "1") {
      auth.useEmulator("http://127.0.0.1:9099");
      db.useEmulator("127.0.0.1", 8080);
    }
    window.mathPracticeFirebase = { auth, db };
    setStatus("ログイン準備完了", true);
    auth.onAuthStateChanged(async user => {
      currentUser = user;
      resolveReady();
      document.getElementById("auth-logout").hidden=!user;
      window.mathPracticeUser = user;
      document.getElementById("admin-mode-card").hidden=false;
      if (!user) { setStatus("ログインしていません"); return; }
      try {
        const profile = await db.collection("users").doc(user.uid).get();
        const role = profile.exists ? profile.data().role : "student";
        window.mathPracticeProfile = profile.exists ? profile.data() : { role: "student" };
        document.getElementById("admin-mode-card").hidden=false;
        setStatus((role === "admin" ? "管理者" : role === "teacher" ? "教員" : "生徒") + "としてログイン中", true);
      } catch (e) {
        setStatus("ログイン済み・プロフィール取得待ち");
      }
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
    try {
      const snap = await db.collection("users").doc(currentUser.uid).get();
      const actualRole = snap.exists ? snap.data().role : "student";
      if(role==="student"&&!["teacher","admin"].includes(actualRole)&&currentUser.providerData.some(p=>p.providerId==="google.com")){await auth.signOut();if(!dialog.open)openAuth(role);showError(new Error("生徒はメール認証でログインしてください。"));return;}
      if(role==="admin" && actualRole!=="admin"){alert("管理者権限が必要です。");return;}
      if (role === "teacher" && !["teacher","admin"].includes(actualRole)) {
        errorBox.textContent = role === "teacher"
          ? "このアカウントには教員権限がありません。管理者に教員登録を依頼してください。"
          : "教員アカウントでは生徒画面を利用できません。";
        errorBox.classList.remove("hidden");
        if (!dialog.open) { const message=errorBox.textContent; openAuth(role); errorBox.textContent=message; errorBox.classList.remove("hidden"); }
        return;
      }
      window.dispatchEvent(new CustomEvent("mathpractice-authenticated", { detail: { user: currentUser, profile: snap.data() || { role: actualRole }, viewRole: role } }));
      dialog.close();

    } catch (e) { showError(e); }
  }

  googleButton.addEventListener("click",async()=>{
    if(!auth||!db)return;
    googleButton.disabled=submit.disabled=true;
    try{
      const credential=await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
      currentUser=credential.user;
      const snap=await db.collection("users").doc(currentUser.uid).get({source:"server"});
      if(!snap.exists||!["teacher","admin"].includes(snap.data().role)){await auth.signOut();throw new Error("教員権限がありません。管理者に登録を依頼してください。");}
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
        await db.collection("users").doc(credential.user.uid).set({
          uid: credential.user.uid, email, role: "student",
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          app: "math-practice"
        });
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
    if (auth) await auth.signOut();
    location.reload();
  });
})();