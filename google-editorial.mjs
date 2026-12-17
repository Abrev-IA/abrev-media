// Uma conta já configurada no Actions. Escopo e destino fixos, sem redirecionar credenciais.
import { createSign } from "node:crypto";
const audience = "https://oauth2.googleapis.com/token";
const encode = value => Buffer.from(JSON.stringify(value)).toString("base64url");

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
    if (!response.ok) throw Error("Google HTTP "+response.status+([403,404].includes(response.status)?" — verificar acesso da conta ao arquivo":""));
    return response;
  };
}
