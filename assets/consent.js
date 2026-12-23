// Banner cookie + caricamento Meta Pixel SOLO dopo consenso (GDPR)
(function(){
var PIXEL_ID = "4752623035063687"; // Meta Pixel "Filonido Web"
// Le pagine recensione hanno un link personale nell'URL: lì il Pixel non parte mai
var NO_PIXEL = /^\/recensione/.test(location.pathname);
var KEY = "fln_consent2", q = []; // "2": nuova richiesta, perché ora il consenso copre anche l'invio dal server
function get(){ try{ return localStorage.getItem(KEY); }catch(e){ return null; } }
function set(v){ try{ localStorage.setItem(KEY, v); }catch(e){} }
function loadPixel(){
  if(!PIXEL_ID || NO_PIXEL) return;
  if(window.fbq){ fbq("consent", "grant"); flush(); return; }
  !function(f,b,e,v,n,t,s){n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};f._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,"script","https://connect.facebook.net/en_US/fbevents.js");
  fbq("init", PIXEL_ID); fbq("track", "PageView");
  flush();
}
function flush(){ q.forEach(function(a){ send(a[0], a[1], a[2]); }); q = []; }
function send(n, d, id){ if(id) fbq("track", n, d, {eventID: id}); else fbq("track", n, d); }
function cookie(n){ var m = document.cookie.match(new RegExp("(?:^|; )" + n + "=([^;]*)")); return m ? m[1] : ""; }
// Revoca: ferma il Pixel e cancella i suoi cookie
function revoke(){
  q = [];
  if(window.fbq) fbq("consent", "revoke");
  var h = location.hostname, root = h.split(".").slice(-2).join(".");
  ["_fbp","_fbc"].forEach(function(n){ ["", ";domain=" + h, ";domain=." + root].forEach(function(d){ document.cookie = n + "=;path=/;max-age=0" + d; }); });
}
window.flnConsent = function(){ return get()==="yes"; };
// Invia un evento al Pixel; senza una scelta lo tiene in attesa, dopo un rifiuto lo scarta
window.flnTrack = function(n, d, id){
  var c = get(); if(NO_PIXEL || c==="no") return;
  if(c==="yes" && window.fbq) send(n, d||{}, id); else q.push([n, d||{}, id]);
};
// Dati per la conversione lato server: solo con il consenso, altrimenti null
window.flnSignals = function(){
  if(get()!=="yes") return null;
  var c = new URLSearchParams(location.search).get("fbclid");
  return { fbp: cookie("_fbp"), fbc: cookie("_fbc") || (c ? "fb.1." + Date.now() + "." + c : "") };
};
var css = document.createElement("style");
css.textContent = ".ck .x{position:absolute;top:6px;right:6px;flex:none;width:44px;min-height:44px;border:0;font-size:20px;padding:0}.ck{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:99;max-width:520px;margin:0 auto;background:#fff;color:#12261D;border:1px solid #D5E5DB;border-radius:16px;padding:16px;box-shadow:0 12px 40px rgba(8,38,28,.28);font:500 14px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}.ck b{display:block;padding-right:40px;font-size:16px;color:#08261C;margin-bottom:4px}.ck a{color:#0B6E47}.ck div{display:flex;gap:10px;margin-top:12px}.ck button{flex:1;min-height:46px;border-radius:12px;border:2px solid #0B6E47;background:#fff;color:#0B6E47;font:800 15px system-ui,sans-serif;cursor:pointer}.ck button:focus-visible{outline:3px solid #C9A961;outline-offset:2px}";
document.head.appendChild(css);
function banner(){
  if(document.querySelector(".ck")) return;
  var d = document.createElement("div"); d.className = "ck"; d.setAttribute("role","dialog"); d.setAttribute("aria-label","Preferenze cookie");
  d.innerHTML = '<b>La tua privacy</b>Usiamo cookie tecnici necessari al funzionamento del sito e, solo con il tuo consenso, strumenti di marketing di Meta (cookie e invio dei dati dell’ordine) per misurare le nostre campagne. Se rifiuti o chiudi con la X, restano attivi solo i cookie tecnici. Maggiori informazioni nella <a href="privacy.html#cookie">Privacy e Cookie Policy</a>.<div><button type="button" data-v="no">Rifiuta</button><button type="button" data-v="yes">Accetta</button></div><button type="button" class="x" data-v="no" aria-label="Chiudi e continua senza accettare">✕</button>';
  d.addEventListener("click", function(e){ var v = e.target.getAttribute("data-v"); if(!v) return; var was = get(); set(v); d.remove();
    if(v==="yes") loadPixel(); else revoke();
    if(was==="yes" && v==="no") document.dispatchEvent(new Event("fln-revoke")); });
  document.body.appendChild(d);
}
function init(){
  if(get()==="yes") loadPixel(); else if(!get() && !NO_PIXEL) banner();
  document.addEventListener("click", function(e){ var t = e.target.closest("[data-cookie]"); if(t){ e.preventDefault(); banner(); } });
}
if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
