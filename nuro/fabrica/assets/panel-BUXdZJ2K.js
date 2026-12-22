import{bJ as O,bK as K}from"./index-2_Z1S3Jj.js";import"./vendor-O98sC3uT.js";import"./motion-DqEsRgX4.js";const T="nuro-ads:panel:abierto",D="nuro-ads:panel:arriba",W=`
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.raiz {
  position: fixed; left: 12px; bottom: calc(12px + env(safe-area-inset-bottom, 0px)); z-index: 2147483000;
  display: flex; flex-direction: column-reverse; align-items: flex-start; gap: 8px; max-width: calc(100vw - 24px);
  font-family: var(--font-sans, system-ui, sans-serif); font-size: 13px; line-height: 1.45; color: var(--tiza, #f4f2ee);
  -webkit-font-smoothing: antialiased;
}
.raiz[data-arriba] { bottom: auto; top: calc(12px + env(safe-area-inset-top, 0px)); flex-direction: column; }
button { font: inherit; color: inherit; }
button:focus-visible, summary:focus-visible { outline: 2px solid var(--naranja, #fe4d04); outline-offset: 2px; }
.pildora {
  display: inline-flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 12px 0 10px; cursor: pointer;
  border-radius: var(--r-pill, 999px); border: 1px solid var(--linea-2, rgba(244,242,238,.14));
  background: var(--vidrio-fuerte, rgba(14,15,17,.9)); box-shadow: var(--sombra-flota, 0 24px 60px -24px rgba(4,5,6,.65));
  font-size: 12px;
}
.pildora:hover { border-color: var(--linea-3, rgba(244,242,238,.24)); }
.punto { width: 8px; height: 8px; border-radius: 50%; background: var(--naranja, #fe4d04); flex: none; }
.marca {
  font-family: var(--font-display, inherit); font-style: italic; font-weight: 700; font-stretch: var(--display-ancho, 118%);
  letter-spacing: var(--track-mayus, .14em); text-transform: uppercase;
}
.modo { color: var(--tiza-2, #bdb8b0); }
.cuenta {
  min-width: 20px; padding: 0 6px; border-radius: var(--r-pill, 999px); background: var(--grafito-700, #202227);
  font-variant-numeric: tabular-nums; text-align: center;
}
.panel {
  width: 380px; max-width: calc(100vw - 24px); max-height: min(72vh, 600px); overflow: auto; overscroll-behavior: contain;
  padding: 14px 14px 10px; border-radius: var(--r-md, 16px); border: 1px solid var(--linea-2, rgba(244,242,238,.14));
  background: var(--grafito-850, #131417); box-shadow: var(--sombra-flota, 0 24px 60px -24px rgba(4,5,6,.65));
}
.panel[hidden] { display: none; }
.cabeza { display: flex; align-items: flex-start; gap: 8px; }
.cabeza h2 { margin: 0; font-size: 14px; line-height: 1.2; }
.cabeza p { margin: 4px 0 0; color: var(--tiza-2, #bdb8b0); font-size: 12px; }
.acciones { margin-left: auto; display: flex; gap: 4px; }
.icono {
  width: 32px; height: 32px; display: inline-grid; place-items: center; cursor: pointer; border-radius: var(--r-xs, 6px);
  border: 1px solid transparent; background: transparent; font-size: 15px; line-height: 1;
}
.icono:hover { background: var(--grafito-700, #202227); }
h3 {
  margin: 16px 0 6px; font-size: 11px; font-weight: 600; letter-spacing: var(--track-mayus, .14em); text-transform: uppercase;
  color: var(--niebla, #8e8a83);
}
dl { margin: 0; display: grid; grid-template-columns: max-content 1fr; gap: 4px 10px; }
dt { color: var(--niebla, #8e8a83); }
dd { margin: 0; overflow-wrap: anywhere; }
.nota { margin: 6px 0 0; color: var(--tiza-2, #bdb8b0); font-size: 12px; }
.nota[data-aviso] { padding-left: 8px; border-left: 2px solid var(--aviso, #ffc43d); color: var(--tiza, #f4f2ee); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
.chip {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: var(--r-pill, 999px);
  border: 1px solid var(--linea-2, rgba(244,242,238,.14)); color: var(--tiza-2, #bdb8b0); font-size: 11px;
}
.chip[data-si] { color: var(--ok, #2fcf7f); background: var(--ok-soft, rgba(47,207,127,.14)); border-color: transparent; }
.botones { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.boton {
  min-height: 32px; padding: 0 12px; cursor: pointer; border-radius: var(--r-sm, 10px);
  border: 1px solid var(--linea-3, rgba(244,242,238,.24)); background: transparent; font-size: 12px; font-weight: 600;
}
.boton:hover { background: var(--grafito-700, #202227); }
.boton.primario { background: var(--naranja, #fe4d04); color: var(--naranja-ink, #0e0f11); border-color: transparent; }
.boton.primario:hover { background: var(--naranja-hover, #ff6a2b); }
ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 2px; }
li.evento { border-left: 2px solid transparent; padding-left: 8px; }
li.evento[data-tipo="conversion"] { border-left-color: var(--naranja, #fe4d04); }
li.evento[data-tipo="aviso"] { border-left-color: var(--aviso, #ffc43d); }
summary { display: flex; gap: 8px; align-items: baseline; padding: 4px 0; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
.hora { color: var(--niebla, #8e8a83); font-variant-numeric: tabular-nums; flex: none; }
/* break-word y no anywhere: con anywhere el nombre se achica hasta cortar la palabra («Conversi|ones»); así lo que
   se achica es el detalle, que sí puede cortar (URLs, IDs). */
.nombre { font-weight: 600; overflow-wrap: break-word; }
.conv { color: var(--naranja-texto, #ff6a2b); }
.detalle { color: var(--tiza-2, #bdb8b0); overflow-wrap: anywhere; }
.destino { margin-left: auto; flex: none; color: var(--niebla, #8e8a83); font-size: 11px; }
pre {
  margin: 4px 0 6px; padding: 8px; border-radius: var(--r-xs, 6px); background: var(--grafito-900, #0e0f11);
  color: var(--tiza-2, #bdb8b0); font: 11px/1.5 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  white-space: pre-wrap; overflow-wrap: anywhere;
}
.vacio { color: var(--niebla, #8e8a83); margin: 0; }
.pie { margin: 12px 0 0; color: var(--niebla, #8e8a83); font-size: 11px; }
.sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
@media (prefers-reduced-motion: no-preference) {
  .pildora, .boton, .icono { transition: background-color .16s var(--ease-out, ease-out), border-color .16s var(--ease-out, ease-out), transform .16s var(--ease-out, ease-out); }
  .pildora:active, .boton:active { transform: scale(.97); }
  .punto[data-latido] { animation: latido .6s var(--ease-out, ease-out); }
  @keyframes latido { 0% { transform: scale(1); } 40% { transform: scale(1.8); } 100% { transform: scale(1); } }
}
`;function o(e,a,r={},...i){const s=e.createElement(a);for(const[l,c]of Object.entries(r))s.setAttribute(l,c);for(const l of i)l&&s.append(l);return s}const Q=new Intl.NumberFormat("es-AR",{style:"currency",currency:"ARS",maximumFractionDigits:0}),X=new Intl.DateTimeFormat("es-AR",{hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});function $(e,a){const r=a-Date.parse(e);if(!Number.isFinite(r))return"";const i=Math.round(r/6e4);if(i<1)return"recién";if(i<60)return`hace ${i} min`;const s=Math.round(i/60);if(s<24)return`hace ${s} h`;const l=Math.round(s/24);return`hace ${l} ${l===1?"día":"días"}`}function P(e){const r=[e.utm_source??(e.gclid||e.gbraid||e.wbraid||e.gad_source?"google":e.referrer??"directo"),e.utm_medium??(e.gclid||e.gbraid||e.wbraid?"cpc":void 0)].filter(Boolean).join(" / ");return e.utm_campaign?`${r} · «${e.utm_campaign}»`:r}function I(e){return typeof e.value=="number"?Q.format(e.value):""}function Y(e){if(typeof e!="string"||!e)return"";try{const a=new URL(e);return`${a.pathname}${a.hash}${a.search?" + campaña":""}`}catch{return""}}function A(e){const a=e.datos;switch(e.tipo){case"conversion":{const r=typeof a.resultado=="string"?a.resultado:"",i=typeof a.transaction_id=="string"?a.transaction_id:"",s=r==="duplicada"?"duplicada: no se cuenta":r==="sin-etiqueta"?"sin etiqueta de Ads":"";return{nombre:`Conversión ${e.nombre}`,detalle:[I(a),i,s].filter(Boolean).join(" · ")}}case"evento":{const r=Array.isArray(a.items)?`${a.items.length} ${a.items.length===1?"item":"items"}`:"";return{nombre:e.nombre,detalle:[Y(a.page_location),r,I(a)].filter(Boolean).join(" · ")}}case"consentimiento":{const r=O.filter(i=>a[i]==="granted").length;return{nombre:`Consentimiento ${e.nombre}`,detalle:`${r} de 4 concedidas`}}case"usuario":return{nombre:"Conversiones mejoradas",detalle:typeof a.omitido=="string"?`no se manda (${a.omitido})`:"user_data listo"};case"aviso":return{nombre:"Aviso",detalle:e.nombre};case"config":return{nombre:"Inicio",detalle:`modo ${String(a.modo)} · ${String(a.sitio)}`}}}const Z={demo:"en memoria",gtag:"a Google",ninguno:"—"};function aa(e,a){if(!a.body)return a.addEventListener("DOMContentLoaded",()=>aa(e,a),{once:!0}),()=>{};if(a.querySelector("[data-nuro-ads-panel]"))return()=>{};const r=o(a,"div",{"data-nuro-ads-panel":""}),i=r.attachShadow({mode:"open"}),s=o(a,"style",{},W),l=o(a,"div",{class:"raiz"}),c=o(a,"span",{class:"punto","aria-hidden":"true"}),C=o(a,"span",{class:"cuenta"},"0"),m=o(a,"button",{type:"button",class:"pildora","aria-expanded":"false","aria-controls":"nuro-ads-panel"},c,o(a,"span",{class:"marca"},"Ads"),o(a,"span",{class:"modo"},e.modo),C,o(a,"span",{class:"sr"}," eventos medidos")),B=o(a,"h2",{id:"nuro-ads-titulo",class:"marca"},"Medición · Google Ads"),N=e.modo==="demo"?"Modo demo: no sale nada a la red; los eventos quedan en memoria.":`Modo real: ${[e.destinos.ads,e.destinos.ga4].filter(Boolean).join(" + ")} · etiquetas: ${e.destinos.etiquetas.join(", ")||"ninguna"}`,b=o(a,"button",{type:"button",class:"icono"}),E=o(a,"button",{type:"button",class:"icono","aria-label":"Cerrar el panel"},o(a,"span",{"aria-hidden":"true"},"×")),F=o(a,"div",{class:"cabeza"},o(a,"div",{},B,o(a,"p",{},`${N} Sitio: ${e.sitio}.`)),o(a,"div",{class:"acciones"},b,E)),v=o(a,"div"),_=o(a,"div"),S=o(a,"h3",{},"Eventos"),f=o(a,"ol",{reversed:""}),L=o(a,"p",{class:"sr","aria-live":"polite"}),G=o(a,"p",{class:"pie"},"Los datos personales se ven enmascarados. Para sacar el panel: ?ads=off en la URL."),x=o(a,"section",{id:"nuro-ads-panel",class:"panel","aria-labelledby":"nuro-ads-titulo"},F,o(a,"h3",{},"Atribución"),v,o(a,"h3",{},"Consentimiento"),_,S,f,G);l.append(m,x,L),i.append(s,l);let p=e.sesion.leer(T)==="1",u=e.sesion.leer(D)==="1";const j=()=>{l.toggleAttribute("data-arriba",u),b.setAttribute("aria-label",u?"Llevar el panel abajo":"Llevar el panel arriba"),b.replaceChildren(o(a,"span",{"aria-hidden":"true"},u?"↓":"↑"))},q=()=>{x.hidden=!p,m.setAttribute("aria-expanded",String(p))},h=(n,t)=>[o(a,"dt",{},n),o(a,"dd",{},t)],y=n=>{const t=Date.now();if(!n){v.replaceChildren(o(a,"p",{class:"vacio"},"Llegó sin parámetros de campaña (entrada directa u orgánica). Probá con ?utm_source=google&gclid=PRUEBA123."));return}const d=n.click?`${n.click.tipo} ${K(n.click.valor)} · ${$(n.click.fecha,t)}`:"sin click de Ads";v.replaceChildren(o(a,"dl",{},...h("Último toque",`${P(n.ultimoToque)} · ${n.ultimoToque.landing} · ${$(n.ultimoToque.fecha,t)}`),...h("Primer toque",n.toques>1?`${P(n.primerToque)} · ${$(n.primerToque.fecha,t)}`:"el mismo"),...h("Click de Ads",d)),o(a,"p",{class:"nota"},n.guardada?`Guardada en este navegador hasta el ${new Date(n.vence).toLocaleDateString("es-AR")}.`:"Solo en memoria: sin ad_storage no se guarda nada."))},R=n=>{const t=o(a,"ul",{class:"chips"},...O.map(z=>o(a,"li",n[z]==="granted"?{class:"chip","data-si":""}:{class:"chip"},`${z}: ${n[z]==="granted"?"sí":"no"}`))),d=o(a,"button",{type:"button",class:"boton primario"},"Aceptar todo"),g=o(a,"button",{type:"button",class:"boton"},"Solo necesarias");d.addEventListener("click",()=>e.actualizarConsentimiento({ad_storage:"granted",ad_user_data:"granted",ad_personalization:"granted",analytics_storage:"granted"})),g.addEventListener("click",()=>e.actualizarConsentimiento({ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied",analytics_storage:"denied"}));const k=e.concedidoEnRegiones;_.replaceChildren(t,o(a,"div",{class:"botones"},d,g),o(a,"p",k.length?{class:"nota","data-aviso":""}:{class:"nota"},k.length?`Por defecto, Google lo da por concedido en ${k.join(", ")} (decisión de Nuro). El resto, denegado.`:"Por defecto, todo denegado hasta que la persona elija."),o(a,"p",{class:"nota"},"Simula el banner de cookies: así se ve Consent Mode v2 en vivo."))},U=n=>{const{nombre:t,detalle:d}=A(n),g=o(a,"summary",{},o(a,"span",{class:"hora"},X.format(n.t)),o(a,"span",{class:n.tipo==="conversion"?"nombre conv":"nombre"},t),d?o(a,"span",{class:"detalle"},d):null,o(a,"span",{class:"destino"},Z[n.destino]));return o(a,"li",{class:"evento","data-tipo":n.tipo},o(a,"details",{},g,o(a,"pre",{},JSON.stringify(n.datos,null,2))))},J=n=>n.filter(t=>t.tipo==="evento"||t.tipo==="conversion").length,M=()=>{const n=e.registro(),t=J(n);if(C.textContent=String(t),S.textContent=`Eventos (${t})`,n.length===0){f.replaceChildren(o(a,"li",{class:"vacio"},"Todavía nada."));return}f.replaceChildren(...n.slice().reverse().map(U))},V=()=>{j(),q(),y(e.atribucion()),R(e.consentimiento()),M()},w=n=>{p=n,e.sesion.escribir(T,p?"1":"0"),q(),p&&y(e.atribucion())};m.addEventListener("click",()=>w(!p)),E.addEventListener("click",()=>{w(!1),m.focus()}),b.addEventListener("click",()=>{u=!u,e.sesion.escribir(D,u?"1":"0"),j(),b.focus()}),x.addEventListener("keydown",n=>{n.key==="Escape"&&(n.stopPropagation(),w(!1),m.focus())});const H=e.escuchar(n=>{M(),n.tipo==="consentimiento"&&(R(e.consentimiento()),y(e.atribucion())),n.tipo==="conversion"&&(L.textContent=`${A(n).nombre}: ${A(n).detalle||"registrada"}`),(n.tipo==="evento"||n.tipo==="conversion")&&(c.removeAttribute("data-latido"),c.offsetWidth,c.setAttribute("data-latido",""))});return V(),a.body.appendChild(r),()=>{H(),r.remove()}}export{aa as montarPanel};
