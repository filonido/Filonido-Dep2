// Mostra le recensioni approvate nella sezione #recensioni
(function(){
  var box=document.getElementById("rlist"), sum=document.getElementById("rsum"), sec=document.getElementById("recensioni");
  if(!box||!sum||!sec) return;
  fetch("/api/reviews").then(function(r){return r.json()}).then(function(L){
    if(!L||!L.length) return;
    var st=function(n){return "★★★★★".slice(0,n)+"☆☆☆☆☆".slice(0,5-n)};
    var avg=L.reduce(function(a,r){return a+r.s},0)/L.length;
    sum.innerHTML='<span class="stars"></span> <b></b> · <span></span>';
    sum.children[0].textContent=st(Math.round(avg));
    sum.children[1].textContent=avg.toFixed(1).replace(".",",")+" su 5";
    sum.children[2].textContent=L.length+(L.length===1?" recensione":" recensioni");
    box.innerHTML="";
    L.forEach(function(r){
      var d=document.createElement("div");d.className="rev";
      d.innerHTML='<div class="stars"></div><b></b><p></p><div class="v"></div>';
      d.children[0].textContent=st(r.s);d.children[1].textContent=r.t||"";d.children[2].textContent=r.b;
      d.children[3].textContent="Acquisto verificato · "+r.n;
      box.appendChild(d);
    });
    var n=document.createElement("p");n.style.cssText="font-size:13px;color:#4F6A5D;margin-top:8px";
    n.textContent="Le recensioni arrivano solo da clienti che hanno acquistato il prodotto (link personale inviato via email dopo l’ordine). Pubblichiamo le recensioni positive e negative, escludendo solo contenuti offensivi o spam.";
    box.appendChild(n);
    sec.hidden=false;
  }).catch(function(){});
})();
