
  "use strict";
  async function fetchJson(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error("Could not load " + path + " (" + response.status + ")");
    return response.json();
  }
  async function initialize() {
  const [data, structureData] = await Promise.all([
    fetchJson("./data/catalog.json"), fetchJson("./data/structures.json")
  ]);
  const recipeCache = new Map();
  async function fetchRecipe(id) {
    if (!byId.has(id)) throw new Error("Unknown recipe");
    if (!recipeCache.has(id)) {
      const pending = fetchJson("./data/recipes/" + encodeURIComponent(id) + ".json").then(recipe => {
        if (recipe.id !== id || !Array.isArray(recipe.steps)) throw new Error("Invalid recipe file");
        return recipe;
      }).catch(error => { recipeCache.delete(id); throw error; });
      recipeCache.set(id, pending);
    }
    return recipeCache.get(id);
  }
  const recipes=data.recipes;
  const byId=new Map(recipes.map(r=>[r.id,r]));
  const $=id=>document.getElementById(id);
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const pretty=s=>String(s??"").replace(/[_-]/g," ").replace(/\b\w/g,c=>c.toUpperCase());
  const searchText=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const normalValue=(array)=>array.length===3?array[1]:array[0];
  const readStore=(key,def)=>{try{return JSON.parse(localStorage.getItem(key))??def;}catch{return def;}};
  const writeStore=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));}catch{}};
  const saved=new Set(readStore("frontier-brew-saved",[]).filter(id=>byId.has(id)));
  const initialTiming=readStore("frontier-brew-timing",data.timing);
  const validTiming=t=>t&&Number.isFinite(t.minuteTicks)&&t.minuteTicks>=1&&Number.isFinite(t.yearTicks)&&t.yearTicks>=1&&Number.isFinite(t.tps)&&t.tps>=1&&t.tps<=20;
  let timing=validTiming(initialTiming)?initialTiming:{...data.timing};
  const state={type:"",group:"",difficulty:"",method:"",barrel:"",effect:"",query:"",sort:"name",savedOnly:false,page:1,view:readStore("frontier-brew-view","grid")==="list"?"list":"grid"};
  const pageSize=36;
  const recipeDialog=$("recipe-dialog");
  const timingDialog=$("timing-dialog");
  let currentRecipe=null;
  let detailHistory=[];
  let requestVersion=0;
  let pendingRecipeId=null;
  let toastTimer;
  const qualities=["All qualities","Low quality","Standard quality","Excellent quality"];
  const typeLabel=r=>r.category==="alcoholic"?"Alcoholic":"Alcohol-free";
  const recipeColor=r=>normalValue(r.colors);
  const stages={cook:"Cook",mix:"Mix",distill:"Distill",age:"Age"};
  
  const barrelName=x=>x==="any"?"Any barrel":pretty(x)+" barrel";
  const typeTag=r=>'<span class="type-tag '+(r.category==="alcoholic"?"alc":"")+'"><span class="dot"></span>'+typeLabel(r)+'</span>';
  const bottle=r=>'<div class="drink-visual" style="--drink:'+esc(recipeColor(r))+'" aria-hidden="true"><span class="bottle"></span></div>';
  function ingredientName(i){
    return i.key==="dragons_breath"?"Dragon’s Breath":pretty(i.key);
  }
  const duration = formatDuration;
  const secondsFor = stage => stageSeconds(stage, timing);
  const timedSeconds=r=>r.steps.reduce((sum,step)=>sum+secondsFor(step),0);
  function methodSummary(r){
    const types=[...new Set(r.steps.map(s=>stages[s.type]))];
    return types.join(" · ");
  }
  function modifierAt(r,key,index){
    const val=r.modifiers[key];
    if(val===undefined)return "—";
    const v=String(val).split("/");
    return v.length===3?v[index]:v[0];
  }
  function effectKey(e){
    return e.value.split("/")[0].toLowerCase().replace(/^minecraft:/,"");
  }
  function effectName(key){
    const names={dolphins_grace:"Dolphin’s Grace",breath_of_the_nautilus:"Breath of the Nautilus",health_boost:"Health Boost",instant_health:"Instant Health"};
    return names[key]||pretty(key);
  }
  recipes.forEach(r => { r.search = searchText(r.search); });
  function showToast(message){
    clearTimeout(toastTimer);
    const toast=$("toast");
    const feedback=$("detail-feedback");
    toast.hidden=true;
    feedback.hidden=true;
    const target=recipeDialog.open?feedback:toast;
    target.textContent=message;
    target.hidden=false;
    toastTimer=setTimeout(()=>{target.hidden=true;},2300);
  }
  function updateSaved(){
    $("saved-count").textContent=saved.size;
    $("saved-toggle").classList.toggle("active",state.savedOnly);
    $("saved-toggle").setAttribute("aria-pressed",state.savedOnly);
    writeStore("frontier-brew-saved",[...saved]);
  }
  function toggleSaved(id){
    if(saved.has(id)){saved.delete(id);showToast("Removed from saved recipes");}
    else{saved.add(id);showToast("Recipe saved");}
    updateSaved();render();
    if(currentRecipe)updateDetailSave();
  }
  function updateDetailSave(){
    const isSaved=saved.has(currentRecipe?.id);
    $("detail-save").textContent=isSaved?"★ Saved":"☆ Save";
    $("detail-save").classList.toggle("active",isSaved);
    $("detail-save").setAttribute("aria-pressed",isSaved);
  }
  function rebuildGroup(){
    const filtered=recipes.filter(r=>!state.type||r.category===state.type);
    const groups=new Map();
    for(const r of filtered){
      if(!groups.has(r.group))groups.set(r.group,{label:r.groupName,count:0});
      groups.get(r.group).count++;
    }
    if(!groups.has(state.group))state.group="";
    $("group").innerHTML='<option value="">All categories</option>'+[...groups].sort((a,b)=>a[1].label.localeCompare(b[1].label)).map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v.label)+' ('+v.count+')</option>').join("");
    $("group").value=state.group;
  }
  function renderTypeOptions(){
    const options=[["","All drinks",recipes.length],["alcoholic","Alcoholic",recipes.filter(r=>r.category==="alcoholic").length],["non_alcoholic","Alcohol-free",recipes.filter(r=>r.category==="non_alcoholic").length]];
    $("type-options").innerHTML=options.map(([id,label,count])=>'<button class="type-option '+(state.type===id?"active":"")+'" data-type="'+id+'" aria-pressed="'+(state.type===id)+'"><span>'+label+'</span><span class="count">'+count+'</span></button>').join("");
  }
  function filterRecipes(){
    const terms=searchText(state.query).split(" ").filter(Boolean);
    const [lo,hi]=state.difficulty?state.difficulty.split("-").map(Number):[0,Infinity];
    return recipes.filter(r=>
            (!state.type||r.category===state.type)&&
            (!state.group||r.group===state.group)&&
            (r.difficulty>=lo&&r.difficulty<=hi)&&
            (!state.method||(state.method==="simple"?r.steps.length===1:r.steps.some(s=>s.type===state.method)))&&
            (!state.barrel||(state.barrel==="none"?!r.steps.some(s=>s.type==="age"):r.steps.some(s=>s.type==="age"&&s.barrel===state.barrel)))&&
            (!state.effect||(state.effect==="with-effects"?r.effects.length>0:state.effect==="no-effects"?r.effects.length===0:r.effects.some(e=>effectKey(e)===state.effect)))&&
            (!state.savedOnly||saved.has(r.id))&&
            terms.every(t=>r.search.includes(t))
    ).sort((a,b)=>{
      if(state.sort==="name-desc")return b.name.localeCompare(a.name);
      if(state.sort==="easy"||state.sort==="hard")return (state.sort==="easy"?a.difficulty-b.difficulty:b.difficulty-a.difficulty)||a.name.localeCompare(b.name);
      if(state.sort==="fast"||state.sort==="slow")return (state.sort==="fast"?timedSeconds(a)-timedSeconds(b):timedSeconds(b)-timedSeconds(a))||a.name.localeCompare(b.name);
      return a.name.localeCompare(b.name);
    });
  }
  function recipeCard(r){
    const isSaved=saved.has(r.id);
    return '<article class="recipe-card"><button class="card-main" data-recipe="'+esc(r.id)+'" aria-label="View recipe: '+esc(r.name)+'"><div class="card-top">'+bottle(r)+'<div class="card-title"><h3>'+esc(r.name)+'</h3><div class="card-category">'+esc(r.groupName)+'</div>'+(r.category==="non_alcoholic"&&r.effects.length?'<div class="card-effects">'+esc([...new Set(r.effects.map(e=>effectName(effectKey(e))))].join(" · "))+'</div>':"")+'</div></div><div class="card-meta">'+typeTag(r)+'<span class="diff">Difficulty <strong>'+r.difficulty+'/10</strong></span></div><div class="brew-summary"><span>'+esc(methodSummary(r))+'</span><span class="card-steps">'+r.steps.length+' '+(r.steps.length===1?"step":"steps")+'</span></div></button><button class="heart '+(isSaved?"saved":"")+'" data-save="'+esc(r.id)+'" aria-label="'+(isSaved?"Remove from saved: ":"Save recipe: ")+esc(r.name)+'" aria-pressed="'+isSaved+'">'+(isSaved?"★":"☆")+'</button></article>';
  }
  function pagerButton(n,label,current=false,disabled=false){
    return '<button class="page-btn'+(current?" current":"")+'" data-page="'+n+'" '+(current?'aria-current="page" ':"")+(disabled?"disabled ":"")+'>'+label+'</button>';
  }
  function render(){
    const results=filterRecipes();
    const pages=Math.max(1,Math.ceil(results.length/pageSize));
    state.page=Math.min(state.page,pages);
    const start=(state.page-1)*pageSize;
    $("recipe-grid").classList.toggle("list",state.view==="list");
    $("recipe-grid").innerHTML=results.slice(start,start+pageSize).map(recipeCard).join("");
    $("empty").hidden=results.length>0;
    $("results-title").firstChild.textContent=state.savedOnly?"Saved recipes ":state.type==="alcoholic"?"Alcoholic recipes ":state.type==="non_alcoholic"?"Alcohol-free recipes ":"All recipes ";
    $("result-count").textContent=results.length+" "+(results.length===1?"match":"matches");
    $("search-clear").hidden=!state.query;
    $("grid-view").classList.toggle("active",state.view==="grid");
    $("list-view").classList.toggle("active",state.view==="list");
    $("grid-view").setAttribute("aria-pressed",state.view==="grid");
    $("list-view").setAttribute("aria-pressed",state.view==="list");
    if(!results.length){$("pager").innerHTML="";return;}
    const visible=new Set([1,pages,state.page-1,state.page,state.page+1].filter(p=>p>=1&&p<=pages));
    let last=0;let controls=pagerButton(state.page-1,"‹",false,state.page===1);
    for(const p of [...visible].sort((a,b)=>a-b)){
      if(last&&p>last+1)controls+='<span aria-hidden="true" style="color:var(--muted)">…</span>';
      controls+=pagerButton(p,p,p===state.page);last=p;
    }
    controls+=pagerButton(state.page+1,"›",false,state.page===pages);
    $("pager").innerHTML='<span class="range">Showing '+(start+1)+'–'+Math.min(start+pageSize,results.length)+' of '+results.length+'</span><div class="pages">'+controls+'</div>';
  }
  function changeFilter(){state.page=1;render();}
  function resetFilters(){
    Object.assign(state,{type:"",group:"",difficulty:"",method:"",barrel:"",effect:"",query:"",savedOnly:false,page:1,sort:"name"});
    $("search").value="";$("difficulty").value="";$("method").value="";$("barrel").value="";$("effect").value="";$("sort").value="name";
    renderTypeOptions();rebuildGroup();updateSaved();render();
  }
  function ingredientMarkup(i) {
    return '<li><span class="ingredient-count">'+esc(i.quantity)+' ×</span><span>'+esc(ingredientName(i))+'</span></li>';
  }
  function stageMarkup(recipe,index) {
    const guide = recipeDirections(recipe, index, timing, barrelName);
    const actions = guide.actions.map((action, actionIndex) => {
      const items = actionIndex === guide.ingredientAfter
        ? '<ul class="stage-ingredients">'+guide.ingredients.map(ingredientMarkup).join("")+'</ul>'
        : "";
      return '<li>'+esc(action)+items+'</li>';
    }).join("");
    return '<li class="direction-stage"><div class="stage-top"><div><h4>'+esc(guide.title)+'</h4><a class="stage-structure-link" href="#structure='+esc(guide.build)+'" data-build="'+esc(guide.build)+'">'+esc(guide.buildLabel)+' ↗</a></div><div class="stage-duration">'+esc(guide.duration)+'<small>'+esc(guide.units)+'</small></div></div><ol class="stage-actions">'+actions+'</ol></li>';
  }
  function preparationMarkup(recipe) {
    const ingredients = ingredientTotals(recipe);
    const equipment = recipeEquipment(recipe,barrelName);
    return '<section class="detail-section preparation"><h3>Ingredients</h3><p class="section-note">Gather these totals for one batch. Add only the items shown in each stage below.</p><ul class="total-ingredients">'+ingredients.map(ingredientMarkup).join("")+'</ul><h4>Equipment</h4><ul class="equipment-list">'+equipment.map(item => '<li>'+esc(item)+'</li>').join("")+'</ul></section>';
  }
  function effectDisplay(e){
    const parts=e.value.split("/");
    const name=effectName(effectKey(e));
    let desc="";
    if(parts.length===2)desc=parts[1]+" sec";
    else if(parts.length===3){
      const level=parts[1].split("-").map(n=>Number(n)+1).join("–");
      desc="Level "+level+" · "+parts[2]+" sec";
    }
    else desc=parts.slice(1).join(" / ");
    return '<li><div><strong>'+esc(name)+'</strong><div class="stage-sub">'+esc(desc)+'</div></div><span class="effect-quality">'+esc(qualities[e.quality])+'</span></li>';
  }
  function qualityEffectMarkup(r){
    if(r.category!=="non_alcoholic"||!r.effects.some(e=>e.quality>0)){
      return '<ul class="effect-list">'+r.effects.map(effectDisplay).join("")+'</ul>';
    }
    const roman=["","I","II","III","IV","V"];
    const rows=[1,2,3].map(q=>{
      const effects=r.effects.filter(e=>e.quality===0||e.quality===q);
      const items=effects.map(e=>{
        const parts=e.value.split("/");
        const amplifiers=parts[1]?.split("-").map(n=>Number(n)+1);
        const level=parts.length===3?amplifiers.map(n=>roman[n]||n).join("–"):"";
        const seconds=parts.length===3?parts[2]:parts[1];
        return '<li><strong>'+esc(effectName(effectKey(e)))+(level?' '+esc(level):'')+'</strong><span>'+esc(seconds)+' sec</span></li>';
      }).join("");
      return '<div class="quality-effect-card quality-effect-'+q+'"><h4>'+esc(qualities[q])+'</h4><ul>'+items+'</ul></div>';
    }).join("");
    return '<p class="section-note">Effects depend on brew quality. Durations are real seconds, independent of cooking and aging timing settings.</p><div class="quality-effects">'+rows+'</div>';
  }
  function renderDetail(r){
    const genericLore=r.lore.filter(l=>l.quality===0).map(l=>l.value).join(" ");
    const hasEffects=r.effects.length>0;
    const hasHangover=r.modifiers.hangover!==undefined;
    const qualitiesRows=[0,1,2].map((i)=>{
      const c=r.colors.length===3?r.colors[i]:r.colors[0];
      const name=r.names.length===3?r.names[i]:r.names[0];
      const lore=r.lore.filter(l=>l.quality===i+1).map(l=>l.value).join(" ");
      return '<tr><td>'+esc(qualities[i+1])+'</td><td><span class="quality-color" style="background:'+esc(c)+'"></span>'+esc(name)+(lore?'<span class="quality-lore">'+esc(lore)+'</span>':"")+'</td><td>'+esc(modifierAt(r,"alcohol",i))+'</td><td>'+esc(modifierAt(r,"toxins",i))+'</td></tr>';
    }).join("");
    $("detail").innerHTML='<div class="detail-hero">'+bottle(r)+'<div>'+typeTag(r)+'<h2 id="detail-title">'+esc(r.name)+'</h2><p>'+esc(r.groupName)+'</p></div></div>'+
            (genericLore?'<p class="detail-lore">'+esc(genericLore)+'</p>':"")+
            '<div class="detail-stats"><div class="detail-stat"><span>Difficulty</span><strong>'+r.difficulty+'/10</strong></div><div class="detail-stat"><span>Stages</span><strong>'+r.steps.length+'</strong></div><div class="detail-stat"><span>Timed stages</span><strong>'+esc(duration(timedSeconds(r)))+'</strong></div></div>'+
            preparationMarkup(r)+
            '<section class="detail-section directions"><h3>Instructions</h3><p class="section-note">Complete each stage in order. Times are real-time estimates at your selected settings; distillation and setup time are not included.</p><ol class="direction-list">'+r.steps.map((stage,index)=>stageMarkup(r,index)).join("")+'</ol></section>'+
            '<section class="detail-section"><h3>Quality & modifiers</h3><p class="section-note">In-game modifiers, not real-world alcohol percentages.</p><table class="quality-table"><thead><tr><th scope="col">Quality</th><th scope="col">Drink name</th><th scope="col">Alcohol</th><th scope="col">Toxins</th></tr></thead><tbody>'+qualitiesRows+'</tbody></table>'+(hasHangover?'<p class="section-note" style="margin-top:10px">Hangover modifier: '+esc(r.modifiers.hangover)+'</p>':"")+'</section>'+
            (hasEffects?'<section class="detail-section"><h3>Potion effects</h3>'+qualityEffectMarkup(r)+'</section>':"")+
            (r.message?'<section class="detail-section"><h3>On consumption</h3><p>'+esc(r.message)+'</p></section>':"")+
            '<div class="detail-footer">Recipe ID: <code>'+esc(r.id)+'</code><br>Displayed times assume '+timing.tps+' TPS, '+timing.minuteTicks+' ticks per brewing minute, and '+timing.yearTicks+' ticks per aging year. No server settings are changed.</div>';
    updateDetailSave();
    $("detail-back").hidden=detailHistory.length===0;
  }
  async function openRecipe(id,fromDetail=false,changeHash=true) {
    const summary = byId.get(id);
    if (!summary) return;
    const version = ++requestVersion;
    pendingRecipeId = id;
    activateView("recipes");
    if (fromDetail && currentRecipe && currentRecipe.id !== id) detailHistory.push(currentRecipe.id);
    if (!fromDetail) detailHistory = [];
    currentRecipe = null;
    $("detail-feedback").hidden = true;
    $("detail-save").disabled = true;
    $("detail-share").disabled = true;
    $("detail-back").hidden = true;
    $("detail").innerHTML = '<h2 id="detail-title">'+esc(summary.name)+'</h2><p role="status">Loading recipe…</p>';
    if (!recipeDialog.open) recipeDialog.showModal();
    recipeDialog.scrollTop = 0;
    if (changeHash) history.replaceState(null,"","#recipe="+encodeURIComponent(id));
    try {
      const recipe = await fetchRecipe(id);
      if (version !== requestVersion || !recipeDialog.open) return;
      currentRecipe = recipe;
      pendingRecipeId = null;
      renderDetail(recipe);
      $("detail-save").disabled = false;
      $("detail-share").disabled = false;
    } catch (error) {
      if (version !== requestVersion || !recipeDialog.open) return;
      $("detail").innerHTML = '<h2 id="detail-title">'+esc(summary.name)+'</h2><p role="alert">This recipe could not be loaded. Please try again.</p><button class="btn primary" id="detail-retry">Retry</button>';
      $("detail-retry").addEventListener("click",()=>openRecipe(id,false,false));
      console.error(error);
    }
  }
  function closeRecipe() {
    requestVersion++;
    pendingRecipeId = null;
    if (recipeDialog.open) recipeDialog.close();
    currentRecipe = null;
    detailHistory = [];
    if (location.hash.startsWith("#recipe=")) history.replaceState(null,"","#recipes");
  }
  const structureInfo={
    small_barrel:{
      title:"Small barrel",description:"A compact barrel made from eight stairs. Useful when space is limited.",
      steps:["Build the lower 2 × 2 layer with upside-down stairs. The full-height side of every stair faces the central seam.","Place the upper 2 × 2 layer using normal stairs facing the same central seam.","Place a sign facing toward any block of the barrel to register it. Wait for the plugin's confirmation. You may then remove the sign.","Right-click the registered barrel and store the brew for its specified aging time."]
    },
    large_barrel:{
      title:"Large barrel",description:"A four-block-long barrel body with a fence tap at one end. Holds three times as many brews as the small barrel.",
      steps:["Build the bottom layer using eight upside-down stairs, four planks down the middle, and the fence tap at the end.","Build the middle layer with planks around the perimeter. Leave the two center cells empty.","Build the top layer with eight normal stairs and four planks down the middle. Point all stairs inward as shown.","Place a sign facing toward any block of the barrel to register it. Wait for confirmation; the sign may then be removed.","Right-click the registered barrel to open it. Age the brew for the recipe's specified time."]
    },
    bamboo_distillery:{
      title:"Bamboo distillery",description:"A three-block-tall distillery built from decorated pots and bamboo fences.",
      steps:["Place two decorated pots side by side at ground level. These are the lower input and output pots.","Sneak while placing a third decorated pot on the input pot; place a bamboo fence on the output pot.","Add a bamboo fence above each side to connect the top. Look for the plugin's construction confirmation.","Right-click either input pot, insert your brew, then right-click the output pot to collect the distilled brew.","Repeat for the number of distillation runs required by the recipe."]
    }
  };
  const readableMaterial=m=>m==="lava"?"Lava (source)":m.replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
  function layerTile(block,id){
    if(!block||block.material==="air")return '<div class="build-tile air" title="Leave empty" aria-label="Leave empty"><span class="tile-symbol">·</span></div>';
    const m=block.material;
    if(m.endsWith("_stairs")){
      const inverted=block.state.half==="top", facing=block.state.facing;
      const arrow={north:"↑",east:"→",south:"↓",west:"←"}[facing];
      const label=(inverted?"Upside-down":"Normal")+" stair, full-height side facing "+facing;
      return '<div class="build-tile stair '+(inverted?"inverted":"normal")+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><span class="tile-symbol">'+arrow+'</span><span>'+(inverted?"Inverted":"Normal")+'</span></div>';
    }
    let cls,label,short,symbol;
    if(m.endsWith("_planks")){cls="planks";label="Planks";short="Planks";symbol="▤";}
    else if(m==="oak_fence"){cls="fence";label="Fence tap";short="Tap";symbol="┼";}
    else if(m==="bamboo_fence"){cls="bamboo";label="Bamboo fence";short="Fence";symbol="╫";}
    else if(m==="decorated_pot"){cls="pot";label=block.z===0?"Decorated pot (input)":"Decorated pot (output)";short=block.z===0?"Input":"Output";symbol="▣";}
    else{cls="";label=readableMaterial(m);short=label;symbol="■";}
    return '<div class="build-tile '+cls+'" title="'+esc(label)+'" aria-label="'+esc(label)+'"><span class="tile-symbol">'+symbol+'</span><span>'+esc(short)+'</span></div>';
  }
  function layerMarkup(s,id,y){
    let cells="";
    const occupied=new Map(s.blocks.filter(b=>b.y===y).map(b=>[b.x+","+b.z,b]));
    for(let z=0;z<s.length;z++){
      for(let x=0;x<s.width;x++){
        cells+=layerTile(occupied.get(x+","+z),id);
      }
    }
    return '<div class="build-layer"><div class="layer-title">Layer '+(y+1)+(y===0?" · bottom":y===s.height-1?" · top":" · middle")+'</div><div class="layer-direction"><span>↑ North</span><span>East →</span></div><div class="layer-grid" style="--cols:'+s.width+'" aria-label="Layer '+(y+1)+' top-down plan">'+cells+'</div></div>';
  }
  function renderStructures(){
    const settings=structureData.settings;
    $("heat-sources").textContent=settings.heatSources.map(readableMaterial).join(", ");
    $("cook-reset-note").textContent=settings.resetCookTimeOnIngredientAdd?"The cooking timer resets when you add an ingredient.":"The cooking timer continues when you add an ingredient.";
    $("schematic-builds").innerHTML=Object.entries(structureInfo).map(([id,info])=>{
      const s=structureData[id];
      const barrel=id!=="bamboo_distillery";
      let materials=Object.entries(s.materials).map(([m,n])=>'<span class="build-item">'+esc(readableMaterial(m))+' <strong>×'+n+'</strong></span>').join("");
      if(barrel)materials+='<span class="build-item">Sign <strong>×1</strong></span>';
      const stepText=info.steps.map(step=>'<li>'+esc(step)+'</li>').join("");
      const legend=barrel?'<strong>↑ → ↓ ←</strong> Full-height side of stair points in this direction · <strong>Inverted</strong> = upside-down · <strong>Normal</strong> = upright · <strong>·</strong> = empty block':'<strong>Input / Output</strong> = decorated pots · <strong>Fence</strong> = bamboo fence · <strong>·</strong> = empty block';
      const size=s.width+' wide × '+s.length+' deep × '+s.height+' high'+(barrel?' · '+s.inventorySize+' inventory slots':'');
      let note="";
      if(barrel){
        const types=settings.barrelTypes.map(readableMaterial).join(", ");
        const sign=settings.signRequiredKeyword?'Use the sign keyword '+settings.signKeywords.join(" / ")+'.':'No particular sign text is required in your supplied configuration.';
        note='<div class="build-note"><p>Use matching wood materials for the barrel type required by the recipe. Accepted types: '+esc(types)+'. Copper barrels use cut copper blocks/stairs (including waxed and oxidized variants); for the large copper barrel, use a wooden fence for the tap. '+esc(sign)+'</p></div>';
      }else{
        note='<div class="build-note"><p>Sneak when placing blocks on decorated pots so you do not accidentally insert the item into the pot.</p></div>';
      }
      return '<article class="build-card" id="build-'+id+'"><h2>'+esc(info.title)+'</h2><p class="build-meta">'+esc(size)+'</p><p class="build-intro">'+esc(info.description)+'</p><div class="build-overview"><figure class="build-visual"><img src="'+esc(s.preview)+'" alt="'+esc(info.title)+' schematic construction preview"><figcaption>3D construction view'+(barrel?' · oak example':'')+'</figcaption></figure><div><h3>Materials'+(barrel?' · oak example':'')+'</h3><div class="build-materials">'+materials+'</div><h3>Build and use</h3><ol class="build-steps">'+stepText+'</ol></div></div><div class="build-layers-head"><h3>Layer-by-layer plan</h3><p>Look down from above. Each square is one block. Build from the bottom layer upward and keep the same orientation for every layer.</p></div><div class="build-layers">'+Array.from({length:s.height},(_,y)=>layerMarkup(s,id,y)).join("")+'</div><div class="build-legend">'+legend+'</div>'+note+'</article>';
    }).join("");
  }
  const pageViews=["welcome","guide","recipes","structures"];
  const guideSections=["overview","equipment","cauldron","distilling","aging","quality","handling","first-brew","troubleshooting"];
  async function renderWelcomeGuide(){
    $("welcome-total").textContent=recipes.length;
    $("welcome-non").textContent=recipes.filter(r=>r.category==="non_alcoholic").length;
    $("welcome-alc").textContent=recipes.filter(r=>r.category==="alcoholic").length;
    const defaults=data.timing;
    $("guide-minute").textContent=duration(defaults.minuteTicks/defaults.tps);
    $("guide-year").textContent=duration(defaults.yearTicks/defaults.tps);
    $("guide-minute-ticks").textContent=defaults.minuteTicks.toLocaleString("en-US")+" ticks · "+defaults.tps+" TPS";
    $("guide-year-ticks").textContent=defaults.yearTicks.toLocaleString("en-US")+" ticks · "+defaults.tps+" TPS";
    $("guide-five-years").textContent=duration(5*defaults.yearTicks/defaults.tps);
    const example=byId.has("green_tea") ? await fetchRecipe("green_tea").catch(()=>null) : null;
    if(example&&example.steps.length===1&&example.steps[0].type==="cook"&&example.steps[0].cauldron==="water"){
      const step=example.steps[0];
      const ingredients=step.ingredients.map(i=>i.quantity+" × "+ingredientName(i)).join(", ");
      const elapsed=duration(step.time*defaults.minuteTicks/defaults.tps);
      $("guide-example").innerHTML='<div class="guide-mini"><h3>'+esc(example.name)+' · Difficulty '+example.difficulty+'/10</h3><p><strong>Ingredients:</strong> '+esc(ingredients)+'</p><ol><li>Place a water-filled cauldron over a valid heat source.</li><li>Add the listed ingredients by right-clicking.</li><li>Wait '+esc(elapsed)+' at the server’s default rate, checking the clock.</li><li>Collect the finished brew with an empty glass bottle and check its quality.</li></ol><a href="#recipe='+encodeURIComponent(example.id)+'">Open the full recipe and its effects →</a></div>';
    }else{
      $("guide-example").innerHTML='<p>Choose a difficulty 1 recipe with one cooking or mixing stage from the recipe catalog.</p>';
    }
  }
  function activateView(view){
    for(const page of pageViews){
      $(page+"-view").hidden=page!==view;
      $(page+"-tab").setAttribute("aria-current",page===view?"page":"false");
    }
  }
  function syncHash(){
    const hash=location.hash;
    if(hash.startsWith("#recipe=")){
      activateView("recipes");
      let id="";
      try{id=decodeURIComponent(hash.slice(8));}catch{}
      if(id&&byId.has(id)){if(id!==pendingRecipeId&&id!==currentRecipe?.id)openRecipe(id,false,false);}
      else if(recipeDialog.open){closeRecipe();}
      return;
    }
    if(recipeDialog.open)closeRecipe();
    if(hash==="#structures"||hash.startsWith("#structure=")){
      activateView("structures");
      if(hash.startsWith("#structure=")){
        const id=hash.slice(11);
        if(id==="cauldrons"||Object.hasOwn(structureInfo,id)){
          $("build-"+id).scrollIntoView({block:"start"});
          return;
        }
      }
      window.scrollTo({top:0});
      return;
    }
    if(hash==="#guide"||hash.startsWith("#guide=")){
      activateView("guide");
      const id=hash.startsWith("#guide=")?hash.slice(7):"overview";
      for(const section of guideSections){
        $("guide-link-"+section).setAttribute("aria-current",section===id?"location":"false");
      }
      if(hash.startsWith("#guide=")&&guideSections.includes(id)){
        $("guide-"+id).scrollIntoView({block:"start"});
      }else{
        window.scrollTo({top:0});
      }
      return;
    }
    if(hash==="#recipes"){
      activateView("recipes");
      window.scrollTo({top:0});
      return;
    }
    activateView("welcome");
    window.scrollTo({top:0});
  }
  async function shareRecipe(){
    if(!currentRecipe)return;
    const url=new URL(location.href);
    url.hash="recipe="+encodeURIComponent(currentRecipe.id);
    try{await navigator.clipboard.writeText(url.toString());showToast("Recipe link copied");}
    catch{
      const field=document.createElement("textarea");field.value=url.toString();field.style.position="fixed";field.style.opacity="0";recipeDialog.append(field);field.select();
      try{if(document.execCommand("copy"))showToast("Recipe link copied");else throw Error();}
      catch{window.prompt("Copy recipe link:",url.toString());}
      field.remove();
    }
  }
  function settingFields(settings){
    $("minute-ticks").value=settings.minuteTicks;$("year-ticks").value=settings.yearTicks;$("server-tps").value=settings.tps;
    timingPreview();
  }
  function timingPreview(){
    const mt=Number($("minute-ticks").value),yt=Number($("year-ticks").value),tps=Number($("server-tps").value);
    $("timing-preview").textContent=mt>0&&yt>0&&tps>0?"One brewing minute: "+duration(mt/tps)+" · One aging year: "+duration(yt/tps):"Enter positive tick values.";
  }
  $("total-count").textContent=recipes.length;
  $("alc-count").textContent=recipes.filter(r=>r.category==="alcoholic").length;
  $("non-count").textContent=recipes.filter(r=>r.category==="non_alcoholic").length;
  const allEffects=[...new Set(recipes.flatMap(r=>r.effects.map(effectKey)))].sort((a,b)=>effectName(a).localeCompare(effectName(b)));
  $("effect").insertAdjacentHTML("beforeend",allEffects.map(key=>'<option value="'+esc(key)+'">'+esc(effectName(key))+'</option>').join(""));
  const barrels=[...new Set(recipes.flatMap(r=>r.steps.filter(s=>s.type==="age").map(s=>s.barrel)))].sort();
  $("barrel").insertAdjacentHTML("beforeend",barrels.map(b=>'<option value="'+esc(b)+'">'+esc(b==="any"?"Any wood accepted":pretty(b))+'</option>').join(""));
  renderTypeOptions();rebuildGroup();updateSaved();render();renderStructures();
  $("site-content").hidden=false;
  $("site-status").hidden=true;
  $("saved-toggle").disabled=false;
  $("timing-open").disabled=false;
  renderWelcomeGuide().catch(console.error);
  syncHash();
  $("type-options").addEventListener("click",e=>{const b=e.target.closest("[data-type]");if(!b)return;state.type=b.dataset.type;renderTypeOptions();rebuildGroup();changeFilter();});
  for(const key of ["group","difficulty","method","barrel","effect","sort"]){$(key).addEventListener("change",e=>{state[key]=e.target.value;changeFilter();});}
  $("search").addEventListener("input",e=>{state.query=e.target.value;changeFilter();});
  $("search-clear").addEventListener("click",()=>{$("search").value="";state.query="";changeFilter();$("search").focus();});
  $("reset").addEventListener("click",resetFilters);$("empty-reset").addEventListener("click",resetFilters);
  $("home-link").addEventListener("click",e=>{e.preventDefault();closeRecipe();location.hash="#welcome";syncHash();});
  $("saved-toggle").addEventListener("click",()=>{if($("recipes-view").hidden){activateView("recipes");history.replaceState(null,"","#recipes");state.savedOnly=true;window.scrollTo({top:0});}else state.savedOnly=!state.savedOnly;updateSaved();changeFilter();});
  $("grid-view").addEventListener("click",()=>{state.view="grid";writeStore("frontier-brew-view","grid");render();});
  $("list-view").addEventListener("click",()=>{state.view="list";writeStore("frontier-brew-view","list");render();});
  $("recipe-grid").addEventListener("click",e=>{const save=e.target.closest("[data-save]"),card=e.target.closest("[data-recipe]");if(save){const id=save.dataset.save;toggleSaved(id);document.querySelector('[data-save="'+id+'"]')?.focus();}else if(card)openRecipe(card.dataset.recipe);});
  $("pager").addEventListener("click",e=>{const b=e.target.closest("[data-page]");if(!b||b.disabled)return;state.page=Number(b.dataset.page);render();$("results-title").scrollIntoView({block:"start",behavior:"smooth"});});
  $("filters-toggle").addEventListener("click",()=>{const open=$("filters").classList.toggle("open");$("filters-toggle").setAttribute("aria-expanded",open);});
  $("detail").addEventListener("click",e=>{const build=e.target.closest("[data-build]");if(build){e.preventDefault();closeRecipe();location.hash="#structure="+build.dataset.build;syncHash();return;}const a=e.target.closest("[data-open]");if(a){e.preventDefault();openRecipe(a.dataset.open,true);}});
  $("detail-close").addEventListener("click",closeRecipe);$("detail-back").addEventListener("click",()=>{const id=detailHistory.pop();if(id){currentRecipe=null;openRecipe(id,true,true);}});
  $("detail-save").addEventListener("click",()=>{if(currentRecipe)toggleSaved(currentRecipe.id);});
  $("detail-share").addEventListener("click",shareRecipe);
  recipeDialog.addEventListener("cancel",e=>{e.preventDefault();closeRecipe();});
  recipeDialog.addEventListener("click",e=>{if(e.target===recipeDialog){const rect=recipeDialog.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)closeRecipe();}});
  window.addEventListener("hashchange",syncHash);
  $("timing-open").addEventListener("click",()=>{settingFields(timing);timingDialog.showModal();});
  $("timing-close").addEventListener("click",()=>timingDialog.close());
  $("restore-timing").addEventListener("click",()=>settingFields(data.timing));
  for(const id of ["minute-ticks","year-ticks","server-tps"])$(id).addEventListener("input",timingPreview);
  $("timing-form").addEventListener("submit",e=>{e.preventDefault();const t={minuteTicks:Number($("minute-ticks").value),yearTicks:Number($("year-ticks").value),tps:Number($("server-tps").value)};if(!validTiming(t))return;timing=t;writeStore("frontier-brew-timing",timing);timingDialog.close();render();if(currentRecipe)renderDetail(currentRecipe);showToast("Timing estimates updated");});

  }
  initialize().catch(error => {
    console.error(error);
    const status = document.getElementById("site-status");
    status.setAttribute("role", "alert");
    status.textContent = location.protocol === "file:"
      ? "Open the Almanac through a web server (not by double-clicking index.html). See README.md for local testing."
      : "The Almanac could not load its recipe catalog. Please refresh the page and check that all site files were uploaded.";
  });
