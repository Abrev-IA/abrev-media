// Uma conta já configurada no Actions. Escopo e destino fixos, sem redirecionar credenciais.
import { createSign } from "node:crypto";
const audience = "https://oauth2.googleapis.com/token";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

export function diagnostico403(data) {
  const erro = data?.error;
  const status = ['PERMISSION_DENIED','RESOURCE_EXHAUSTED','UNAUTHENTICATED'].includes(erro?.status)
    ? erro.status : 'UNKNOWN';
  const reasons = [erro?.reason, ...[erro?.details, erro?.errors]
    .flatMap(items => Array.isArray(items) ? items.map(item => item?.reason) : [])];
  const reason = ['SERVICE_DISABLED','ACCESS_TOKEN_SCOPE_INSUFFICIENT','RATE_LIMIT_EXCEEDED',
    'CONSUMER_INVALID','accessNotConfigured','forbidden','insufficientPermissions','rateLimitExceeded']
    .find(value => reasons.includes(value)) ?? 'UNKNOWN';
  return {status, reason};
}

export async function googleEditorial(scope, send = fetch) {
  if (!["drive.readonly","spreadsheets.readonly","spreadsheets"].includes(scope)) throw Error("Escopo inválido");
  let access;
  try {
    const {client_email: iss, private_key} = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    const iat = Math.floor(Date.now()/1000);
    const jwt = encode({alg:"RS256",typ:"JWT"})+"."+encode({
      iss, scope:"https://www.googleapis.com/auth/"+scope, aud:audience, iat, exp:iat+900
    });
    const assertion = jwt+"."+createSign("RSA-SHA256").update(jwt).sign(private_key,"base64url");
    const result = await send(audience,{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion})});
    if (result.ok) access = (await result.json()).access_token;
  } catch { /* nunca propagar o conteúdo do segredo nem o corpo OAuth */ }
  if (!access) throw Error("Conta Google indisponível. Conferir GOOGLE_SERVICE_ACCOUNT_JSON existente.");
  const root = scope==="drive.readonly" ? "https://www.googleapis.com/drive/v3/files/" : "https://sheets.googleapis.com/v4/spreadsheets/";
  return async (path, body) => {
    if (body && scope!=="spreadsheets") throw Error("Somente leitura");
    const response = await send(root+path,{redirect:"error",signal:AbortSignal.timeout(20000),
      method:body?"POST":"GET", headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},
      body:body?JSON.stringify(body):undefined});
    if (!response.ok) {
      const error=Error("Google HTTP "+response.status);
      if(response.status===403){
        const {status,reason}=diagnostico403(await response.json().catch(()=>null));
        console.warn(`::warning::Google HTTP 403 error.status=${status} reason=${reason}`);
        error.reason=reason;
      }
      error.status=response.status;
      throw error;
    }
    return response;
  };
}
