"use strict";

const CEP_RE = /^\d{8}$/;
const clean = value => String(value || "").trim();
let nominatimQueue = Promise.resolve();
let nominatimLastRequestAt = 0;

async function fetchJson(url, timeoutMs = 4500, extraHeaders = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", ...extraHeaders }
    });
    if (!response.ok) throw Object.assign(new Error("Serviço de consulta indisponível."), { status: response.status });
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function lookupCep(cep) {
  const digits = String(cep || "").replace(/\D/g, "");
  if (!CEP_RE.test(digits)) throw Object.assign(new Error("Informe um CEP válido com 8 dígitos."), { status: 400 });
  let data;
  try {
    data = await fetchJson(`https://viacep.com.br/ws/${digits}/json/`);
    if (data?.erro) throw Object.assign(new Error("CEP_NAO_ENCONTRADO"), { code: "CEP_NOT_FOUND" });
  } catch (error) {
    if (error.code === "CEP_NOT_FOUND") throw Object.assign(new Error("CEP não encontrado. Confira os números informados."), { status: 422 });
    try {
      data = await fetchJson(`https://brasilapi.com.br/api/cep/v2/${digits}`);
    } catch (fallbackError) {
      if (fallbackError.status === 404) throw Object.assign(new Error("CEP não encontrado. Confira os números informados."), { status: 422 });
      throw Object.assign(new Error("Não foi possível validar o CEP agora. Tente novamente."), { status: 503 });
    }
  }
  const result = {
    cep: digits,
    rua: clean(data.logradouro || data.street),
    bairro: clean(data.bairro || data.neighborhood),
    cidade: clean(data.localidade || data.city),
    uf: clean(data.uf || data.state).toUpperCase()
  };
  if (!result.cidade || !/^[A-Z]{2}$/.test(result.uf)) {
    throw Object.assign(new Error("O CEP retornou dados incompletos. Confira e tente novamente."), { status: 422 });
  }
  return result;
}

function normalizeAddress(body) {
  const cep = String(body.cep || "").replace(/\D/g, "");
  const values = {
    cep,
    rua: clean(body.rua).slice(0, 180),
    numero: clean(body.numero).slice(0, 20),
    complemento: clean(body.complemento).slice(0, 100),
    bairro: clean(body.bairro).slice(0, 100),
    cidade: clean(body.cidade).slice(0, 100),
    uf: clean(body.uf).toUpperCase().slice(0, 2)
  };
  if (!CEP_RE.test(cep)) throw Object.assign(new Error("Informe um CEP válido com 8 dígitos."), { status: 400 });
  if (values.rua.length < 2 || !values.numero || values.bairro.length < 2 || values.cidade.length < 2 || !/^[A-Z]{2}$/.test(values.uf)) {
    throw Object.assign(new Error("Preencha logradouro, número (ou S/N), bairro, cidade e UF."), { status: 400 });
  }
  return values;
}

async function validateAddress(body) {
  const address=normalizeAddress(body);
  await lookupCep(address.cep);
  if(body.confirmar_endereco)return {...address,geocodificado:false};
  let geocodificado=false;
  const queries=[
    new URLSearchParams({format:"jsonv2",limit:"1",addressdetails:"1",country:"Brasil",postalcode:address.cep,street:[address.rua,address.numero].filter(Boolean).join(" "),city:address.cidade,state:address.uf}),
    new URLSearchParams({format:"jsonv2",limit:"1",addressdetails:"1",country:"Brasil",street:[address.rua,address.bairro].filter(Boolean).join(", "),city:address.cidade,state:address.uf}),
    new URLSearchParams({format:"jsonv2",limit:"1",addressdetails:"1",country:"Brasil",postalcode:address.cep,city:address.cidade,state:address.uf})
  ];
  for(const query of queries){
    try{
      const previousRequest=nominatimQueue;let releaseRequest;
      nominatimQueue=new Promise(resolve=>{releaseRequest=resolve;});
      let geo;
      try{
        await previousRequest;
        const wait=Math.max(0,1100-(Date.now()-nominatimLastRequestAt));
        if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
        nominatimLastRequestAt=Date.now();
        geo=await fetchJson("https://nominatim.openstreetmap.org/search?"+query,5000,{"User-Agent":"ArrudasChocolates/1.0 (contato@arrudaschocolates.com.br)"});
      }finally{releaseRequest();}
      const geoAddress=geo?.[0]?.address||{};
      const geoCep=String(geoAddress.postcode||"").replace(/\D/g,"");
      if(geoAddress.country_code==="br"&&(!geoCep||geoCep===address.cep)){geocodificado=true;break;}
    }catch{/* O mapa é complementar: timeout/cobertura não invalidam CEP válido. */}
  }
  return {...address,geocodificado};
}

module.exports = { lookupCep, validateAddress };
