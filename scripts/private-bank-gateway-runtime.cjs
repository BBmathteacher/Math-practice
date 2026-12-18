// Candidate runtime adapter. Do not deploy without reviewing IAM, billing, and the locked dependency build.
const {makeServer,googleVerifier}=require("./private-bank-gateway.cjs");
const {DEDICATED}=require("./admin-target.cjs");
function deploymentConfig(env) {
  if(env.MP_GATEWAY_ARMED!=="true" || !env.K_SERVICE || env.MP_GATEWAY_PROJECT!==DEDICATED ||
    env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || env.GOOGLE_APPLICATION_CREDENTIALS)
    throw Error("Gateway is not armed for the dedicated managed runtime");
  const maxDocuments=Number(env.MP_GATEWAY_MAX_DOCUMENTS);
  const ids=(env.MP_GATEWAY_ALLOWED_MATERIALS??"").split(",");
  const audience=env.MP_GATEWAY_AUDIENCE,subject=env.MP_GATEWAY_CALLER_SUB;
  if (!/^[1-9][0-9]*$/.test(env.MP_GATEWAY_MAX_DOCUMENTS??"") || !Number.isSafeInteger(maxDocuments)|| maxDocuments>3000 ||
      !ids.every(x=>/^[A-Za-z0-9_-]{1,80}$/.test(x)) || new Set(ids).size!==ids.length ||
      !/^https:\/\/(?:[a-z0-9-]+\.)+run\.app$/.test(audience??"") || !/^[0-9]{10,30}$/.test(subject??""))
    throw Error("Invalid gateway configuration");
  const port=Number(env.PORT??8080);
  if(!Number.isInteger(port)||port<1||port>65535)throw Error("Invalid port");
  return {maxDocuments,allowedMaterials:new Set(ids),audience,subject,port};
}
function start(env=process.env) {
  const cfg=deploymentConfig(env);
  // Dependencies are loaded only in an approved managed runtime. No credential file.
  const {OAuth2Client}=require("google-auth-library");
  const {initializeApp,applicationDefault}=require("firebase-admin/app");
  const {initializeFirestore,FieldValue}=require("firebase-admin/firestore");
  let deps;
  const server=makeServer({...cfg,authorize:googleVerifier(new OAuth2Client(),cfg.audience,cfg.subject),
    connect:async()=>{
      if(!deps){
        const app=initializeApp({credential:applicationDefault(),projectId:DEDICATED},"mp-private-gateway");
        deps={db:initializeFirestore(app,{preferRest:true}),timestamp:()=>FieldValue.serverTimestamp()};
      }
      return deps;
    }
  });
  return server.listen(cfg.port,"0.0.0.0");
}
if(require.main===module){
  try{start();}catch{console.error("Gateway startup refused");process.exitCode=1;}
}
module.exports={deploymentConfig,start};
