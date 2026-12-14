// Trusted assessment service. Run locally against both Firebase emulators.
const http = require("node:http");
const fs = require("node:fs");
const {createHash, randomInt} = require("node:crypto");
const {buildRelease} = require("../question-bank-build.cjs");
const {args, connect} = require("./admin-target.cjs");

const dayAt = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
const dayEnd = day => Date.parse(day + "T00:00:00+09:00") + 86400000;
const dayValid = day => typeof day === "string" && /^20\d{2}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(dayEnd(day)) && dayAt(dayEnd(day) - 1) === day;
const fingerprint = text => text.normalize("NFKC").replace(/\s/g, "");
const allowed = (ok, message, status = 400) => {
  if (!ok) throw Object.assign(new Error(message), {status});
};

function approvedPack(input) {
  const {rows, verification, units, version, revealDay} = input;
  allowed(dayValid(revealDay), "模範解答の公開基準日を指定してください。");
  const release = buildRelease(rows, verification, units, version);
  const questions = Object.entries(release.files).filter(([name]) => /^[a-f0-9]{64}\.json$/.test(name))
    .flatMap(([, body]) => JSON.parse(body));
  const stems = new Set();
  for (const q of questions) {
    const stem = fingerprint(q.text);
    allowed(q.id.startsWith("weekly-") && q.originalId && q.explanation?.trim() && !stems.has(stem),
      "Weekly専用ID、原題参照、模範解答、重複の有無を確認してください。");
    stems.add(stem);
  }
  const id = createHash("sha256").update(JSON.stringify([revealDay, questions])).digest("hex");
  return {id, revealsAt:dayEnd(revealDay), questions: new Map(questions.map(q => [q.id, q])), stems};
}

const rangeKey = q => JSON.stringify([q.subject, q.chapter || "未分類", q.section || "未分類", q.subunit]);
const publicQuestion = ({text, choices, mathFormat}) => ({text, choices, mathFormat: mathFormat || null});
const shuffled = rows => {
  const order = [...rows];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
};

function service({db, pack, archives = [], now = Date.now}) {
  const packs = new Map();
  const stems = new Set();
  for (const edition of [pack,...archives]) {
    allowed(!packs.has(edition.id) && ![...edition.stems].some(stem=>stems.has(stem)),
      "Weekly教材版に重複した問題があります。");
    packs.set(edition.id,edition);
    for (const stem of edition.stems) stems.add(stem);
  }
  const ref = (collection, id) => db.collection(collection).doc(id);
  const scheduleRef = id => ref("mpWeeklySchedules", id);
  const activeClass = async (tx, id) => {
    allowed(typeof id === "string" && /^\d{4}-[\w-]{1,40}$/.test(id), "クラスを指定してください。");
    allowed((await tx.get(ref("mpClasses", id))).get("active") === true, "有効なクラスがありません。", 403);
  };
  async function run(token, action, input) {
    const ms = now(), today = dayAt(ms);
    const day = input.day ?? today;
    allowed(dayValid(day) && day <= today, "日付を確認してください。");
    return db.runTransaction(async tx => {
      const [access, settings] = await tx.getAll(ref("mpAccess", token.uid), ref("mpSettings", "access"));
      const account = access.data() || {};
      const admin = account.role === "admin", staff = admin || account.role === "teacher";
      allowed(account.status === "approved" && (staff || account.role === "student") &&
        (admin || settings.get("paused") !== true), "利用権限がありません。", 403);
      const classId = staff ? input.classId : account.classId;
      if (staff && action === "pool") {
        return [...pack.questions.values()].map(q => ({
          id:q.id, subject:q.subject, chapter:q.chapter, section:q.section, subunit:q.subunit
        }));
      }
      allowed(!staff || admin || account.classIds?.includes(classId), "担当クラスを指定してください。", 403);
      await activeClass(tx, classId);
      if (staff && (action === "preview" || action === "publish")) {
        const {count, minutes, lock, start, end, ranges} = input;
        allowed([10,30,50].includes(count) && [5,10].includes(lock) && Number.isInteger(minutes) &&
          minutes <= 180 && minutes * 60 > count * lock && dayValid(start) && dayValid(end) &&
          start >= today && end >= start && dayEnd(end) <= pack.revealsAt && dayEnd(end) - dayEnd(start) <= 31 * 86400000 &&
          Array.isArray(ranges) && ranges.length <= 100 && ranges.every(k => typeof k === "string"),
        "期間、範囲、出題数、制限時間を確認してください。");
        const keys = new Set(ranges);
        const selected = [...pack.questions.values()].filter(q => keys.has(rangeKey(q))).slice(0, count);
        allowed(selected.length === count, "選択範囲に承認済み専用教材が不足しています。");
        const schedule = {pack:pack.id, start, end, count, minutes, lock, ids:selected.map(q=>q.id)};
        if (action === "preview") return selected.map(q=>({...publicQuestion(q),answer:q.answer,explanation:q.explanation}));
        const target = scheduleRef(classId);
        const previous = (await tx.get(target)).data();
        allowed(!previous || previous.end < today, "配信中または予約済みのチャレンジがあります。", 409);
        tx.set(target, schedule);
        return {start, end, count};
      }
      if (action === "ranking" || (staff && action === "attendance")) {
        const query = db.collection("mpWeeklyAttempts").where("classId", "==", classId).where("day", "==", day).limit(100);
        const entries = (await tx.get(query)).docs.map(doc => doc.data());
        const rows = entries.filter(a => staff || a.done || a.deadline <= ms).map(a => ({
          seat:a.seat, answered:a.picks.length, score:a.score, elapsed:a.elapsed ?? a.deadline-a.started,
          finished:a.done || a.deadline <= ms
        }));
        if (action === "attendance") {
          const roster = await tx.get(db.collection("mpAccess").where("classId","==",classId)
            .where("status","==","approved").where("role","==","student").limit(100));
          const started = new Map(rows.map(row=>[row.seat,row]));
          return roster.docs.map(doc=>doc.get("number")).sort((a,b)=>a-b)
            .map(seat=>started.get(seat) || {seat,answered:0,score:null,elapsed:null,finished:false,started:false});
        }
        return rows.sort((a,b)=>b.score-a.score || a.elapsed-b.elapsed || a.seat-b.seat);
      }
      allowed(!staff && ["status","start","answer"].includes(action), "この操作は許可されていません。", 403);
      allowed(action === "status" || day === today, "本日の受験を開いてください。");
      const attemptRef = ref("mpWeeklyAttempts", createHash("sha256").update(token.uid + ":" + day).digest("hex"));
      let attempt = (await tx.get(attemptRef)).data();
      if (!attempt) {
        const schedule = (await tx.get(scheduleRef(classId))).data();
        const available = schedule && schedule.start <= day && day <= schedule.end && packs.has(schedule.pack);
        if (action === "status") return {state:available && day === today ? "ready" : "unavailable"};
        allowed(action === "start" && available, "本日の配信はありません。", 409);
        const deadline = Math.min(ms + schedule.minutes*60000, dayEnd(day));
        allowed(deadline-ms > schedule.count*schedule.lock*1000, "本日の受験受付は終了しました。", 409);
        attempt = {classId, seat:account.number || 0, day, schedule, ids:shuffled(schedule.ids), started:ms,
          deadline, unlock:ms+schedule.lock*1000, picks:[], score:0, done:false};
        tx.create(attemptRef, attempt);
      }
      const examPack = packs.get(attempt.schedule.pack);
      allowed(attempt.classId === classId && examPack, "この受験を再開できません。", 409);
      if (!attempt.done && ms >= attempt.deadline) {
        attempt.done = true;
        attempt.elapsed = attempt.deadline - attempt.started;
        tx.set(attemptRef, attempt);
      } else if (!attempt.done && action === "answer" && input.index === attempt.picks.length) {
        allowed(ms >= attempt.unlock, "回答ロック中です。", 409);
        allowed(Number.isInteger(input.choice) && input.choice >= 0 && input.choice < 4, "選択肢を確認してください。");
        attempt.score += Number(examPack.questions.get(attempt.ids[input.index]).answer === input.choice);
        attempt.picks.push(input.choice);
        attempt.done = attempt.picks.length === attempt.ids.length;
        if (attempt.done) attempt.elapsed = ms - attempt.started;
        attempt.unlock = ms + attempt.schedule.lock*1000;
        tx.set(attemptRef, attempt);
      }
      if (attempt.done) {
        // Others can use the same edition later in this schedule. Release solutions after the whole window.
        const revealsAt = examPack.revealsAt;
        const review = ms >= revealsAt ? attempt.ids.map((id, i) => {
          const q = examPack.questions.get(id);
          return {...publicQuestion(q), answer:q.answer, explanation:q.explanation, chosen:attempt.picks[i] ?? null};
        }) : null;
        return {state:"done", score:attempt.score, count:attempt.ids.length, elapsed:attempt.elapsed, revealsAt, review};
      }
      const index = attempt.picks.length;
      return {state:"running", day, index, count:attempt.ids.length,
        remaining:attempt.deadline-ms, locked:Math.max(0,attempt.unlock-ms),
        question:publicQuestion(examPack.questions.get(attempt.ids[index]))};
    });
  }
  return run;
}

function httpServer({run, auth, origin, emulator = false}) {
  return http.createServer(async (req,res) => {
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Content-Type","application/json; charset=utf-8");
    const reply = (status, value) => {res.statusCode=status;res.end(JSON.stringify(value));};
    if (req.headers.origin !== origin) return reply(403,{error:"接続元を確認してください。"});
    res.setHeader("Access-Control-Allow-Origin",origin);
    res.setHeader("Vary","Origin");
    res.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");
    res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");
    if (req.method === "OPTIONS") {res.statusCode=204;return res.end();}
    const action = req.url.match(/^\/weekly\/(pool|preview|publish|status|start|answer|ranking|attendance)$/)?.[1];
    if (req.method !== "POST" || !action) return reply(404,{error:"操作が見つかりません。"});
    try {
      const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization || "");
      allowed(bearer,"ログインしてください。",401);
      const token = await auth.verifyIdToken(bearer[1], !emulator).catch(()=>null);
      allowed(token && (token.firebase?.sign_in_provider === "google.com" ||
        (emulator && token.firebase?.sign_in_provider === "password")), "ログインし直してください。",401);
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        allowed(Buffer.byteLength(body) <= 16*1024,"入力が大きすぎます。",413);
      }
      let input;
      try {input = JSON.parse(body || "{}");} catch {return reply(400,{error:"入力を確認してください。"});}
      allowed(input && typeof input === "object" && !Array.isArray(input),"入力を確認してください。");
      reply(200,await run(token,action,input));
    } catch (error) {
      reply(error.status || 500,{error:error.status ? error.message : "処理できませんでした。再試行してください。"});
    }
  });
}

// Include released and archived units because previously distributed material can reveal the key.
async function assertSeparate(db, pack) {
  for await (const doc of db.collection("mpUnits").select("body").stream()) {
    const questions=JSON.parse(doc.get("body"));
    allowed(!questions.some(q=>pack.questions.has(q.id) || pack.stems.has(fingerprint(q.text))),
      "通常演習の配信履歴と重複するWeekly教材があります。");
  }
  for await (const doc of db.collection("mathPracticeQuestions").select("text").stream()) {
    const text=doc.get("text");
    allowed(!pack.questions.has(doc.id) && (typeof text !== "string" || !pack.stems.has(fingerprint(text))),
      "通常演習の登録教材と重複するWeekly教材があります。");
  }
}

async function main() {
  const opt = args();
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw Error("This development command requires Firestore and Auth emulators.");
  }
  const {db,auth,emulator} = connect(opt.project);
  const pack = approvedPack(JSON.parse(fs.readFileSync(opt.pack,"utf8")));
  const archives = opt.archives ? JSON.parse(fs.readFileSync(opt.archives,"utf8")).map(approvedPack) : [];
  await assertSeparate(db,pack);
  const server = httpServer({run:service({db,pack,archives}),auth,origin:new URL(opt.origin).origin,emulator});
  server.listen(Number(opt.port || 8138),"127.0.0.1");
}
if (require.main === module) main().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports = {approvedPack, assertSeparate, service, httpServer};
