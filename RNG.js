// Pokémon RNG - versão aprimorada
// Melhoria: paginação, modal de detalhe, cache local, debounce, filtro por tipo, animação de captura e atalhos

(() => {
	const API_BASE = 'https://pokeapi.co/api/v2';
	const TOTAL_POKEMON = 1010;
	const STORAGE_KEY = 'pokedex_caught_v1';
	const CACHE_KEY = 'pokedex_cache_v1';
	const CACHE_SPECIES_KEY = 'pokedex_species_cache_v1';
	const LEGENDARY_COUNT_KEY = 'pokedex_legendary_count_v1';
	const BALL_STATE_KEY = 'pokedex_ball_state_v1';

	// Novos: rastrear uso de bolas e inventário (Great Balls ganhas a cada 10 usadas)
	const BALLS_USED_KEY = 'pokedex_balls_used_v1';
	const BALL_INVENTORY_KEY = 'pokedex_ball_inventory_v1';

	let pokedex = {};
	let cache = {};
	let cacheSpecies = {};
	let legendaryCount = 0;
	let ballState = { level: 0, name: 'Pokébola', progress: 0 };

	// inventário simples (ex.: { great: 0 })
	let ballInventory = { great: 0 };
	// contador de bolas usadas
	let ballsUsed = 0;

	const BALL_TIERS = [
		{ name: 'Pokébola', modifier: 0 },
		{ name: 'Great Ball', modifier: 0.08 },
		{ name: 'Ultra Ball', modifier: 0.15 },
		{ name: 'Master Ball', modifier: 1.0 }
	];
	let totalCount = TOTAL_POKEMON;
	let current = null;

	// pagination
	let page = 1;
	let pageSize = 48;
	let pageTotal = 1;

	// type filter
	let typeFilter = '';

	// elements
	const el = id => document.getElementById(id);
	const btnEncounter = el('btn-encounter');
	const btnRandom3 = el('btn-random3');
	const btnCatch = el('btn-catch');
	const btnRun = el('btn-run');
	const btnExport = el('btn-export');
	const btnImport = el('btn-import');
	const btnReset = el('btn-reset');
	const pokeImage = el('poke-image');
	const pokeName = el('poke-name');
	const pokeId = el('poke-id');
	const pokeTypes = el('poke-types');
	const pokedexEl = el('pokedex');
	const caughtCountEl = el('caught-count');
	const totalCountEl = el('total-count');
	const progressBar = el('progress-bar');
	const searchInput = el('search');
	const importFile = el('import-file');
	const modal = el('modal');
	const modalBody = el('modal-body');
	const modalClose = el('modal-close');
	const pokeballEl = el('pokeball');
	const encounterStatus = el('encounter-status');
	const prevPageBtn = el('prev-page');
	const nextPageBtn = el('next-page');
	const pageNumEl = el('page-num');
	const pageTotalEl = el('page-total');
	const pageSizeSelect = el('page-size');
	const filterTypeSelect = el('filter-type');

	function randInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
	function debounce(fn, ms=250){ let t; return (...a)=>{ clearTimeout(t); t=setTimeout(()=>fn(...a), ms); }; }

	function loadStorage() {
		try { const raw = localStorage.getItem(STORAGE_KEY); if (!raw) return {}; return JSON.parse(raw); }
		catch(e){ console.error('Erro ao ler storage', e); return {}; }
	}
	function saveStorage() { try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(pokedex)); }catch(e){ console.error('Erro ao salvar storage', e);} }
	function loadCache(){ try{ cache = JSON.parse(localStorage.getItem(CACHE_KEY)||'{}')||{} }catch(e){ cache = {}; } try{ cacheSpecies = JSON.parse(localStorage.getItem(CACHE_SPECIES_KEY)||'{}')||{} }catch(e){ cacheSpecies = {}; } }

	function saveSpeciesCache(){ try{ localStorage.setItem(CACHE_SPECIES_KEY, JSON.stringify(cacheSpecies)); }catch(e){} }

	function loadLegendaryCount(){ try{ legendaryCount = parseInt(localStorage.getItem(LEGENDARY_COUNT_KEY)||'0',10) || 0; }catch(e){ legendaryCount = 0; } }
	function saveLegendaryCount(){ try{ localStorage.setItem(LEGENDARY_COUNT_KEY, String(legendaryCount)); }catch(e){} }

	function renderLegendaryCount(){ const el = document.getElementById('legendary-count'); if (el) el.textContent = String(legendaryCount); }

	function loadBallState(){ try{ ballState = JSON.parse(localStorage.getItem(BALL_STATE_KEY)||'{}') || { level:0, name: 'Pokébola', progress:0 }; }catch(e){ ballState = { level:0, name:'Pokébola', progress:0 }; } }
	function saveBallState(){ try{ localStorage.setItem(BALL_STATE_KEY, JSON.stringify(ballState)); }catch(e){} }
	function renderBallState(){ const el = document.getElementById('ball-type'); const prog = document.getElementById('ball-progress'); if (el) el.textContent = ballState.name || BALL_TIERS[ballState.level].name; if (prog) prog.textContent = `(${ballState.progress}/5)`; }

	// Novas funções: load/save uso de bolas e inventário
	function loadBallUsage(){ try{ ballsUsed = parseInt(localStorage.getItem(BALLS_USED_KEY)||'0',10) || 0; }catch(e){ ballsUsed = 0; } }
	function saveBallUsage(){ try{ localStorage.setItem(BALLS_USED_KEY, String(ballsUsed)); }catch(e){} }

	function loadBallInventory(){ try{ ballInventory = JSON.parse(localStorage.getItem(BALL_INVENTORY_KEY)||'{}') || { great:0 }; }catch(e){ ballInventory = { great:0 }; } }
	function saveBallInventory(){ try{ localStorage.setItem(BALL_INVENTORY_KEY, JSON.stringify(ballInventory)); }catch(e){} }

	// tenta renderizar contagem de Great Balls se elemento existir (id="great-count")
	function renderBallInventory(){ const el = document.getElementById('great-count'); if (el) el.textContent = String(ballInventory.great || 0); }

	function tryUpgradeBall(){
		// progress increments when legendary captured; when reaches 5, upgrade level
		ballState.progress = (ballState.progress || 0) + 1;
		if (ballState.progress >= 5){
			if (ballState.level < BALL_TIERS.length - 1){
				ballState.level++;
				ballState.name = BALL_TIERS[ballState.level].name;
			}
			ballState.progress = 0;
		}
		saveBallState();
		renderBallState();
	}

	async function fetchSpecies(idOrName){
		try{
			// species cache keyed by id
			const key = String(idOrName);
			if (cacheSpecies[key]) return cacheSpecies[key];
			const res = await fetch(`${API_BASE}/pokemon-species/${idOrName}`);
			if (!res.ok) throw new Error('species not found');
			const data = await res.json();
			cacheSpecies[key] = data;
			saveSpeciesCache();
			return data;
		}catch(e){ console.warn('fetchSpecies erro', e); return null; }
	}

	async function fetchPokemon(idOrName) {
		try {
			if (cache[idOrName]) return cache[idOrName];
			const res = await fetch(`${API_BASE}/pokemon/${idOrName}`);
			if (!res.ok) throw new Error('Não encontrado');
			const data = await res.json();
			cache[data.id] = data; cache[data.name] = data;
			try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch(e){}
			return data;
		} catch (e) { console.warn('fetchPokemon erro', e); return null; }
	}

	function renderEncounter(poke) {
		if (!poke) { pokeName.textContent='—'; pokeId.textContent='#—'; pokeImage.style.display='none'; pokeTypes.innerHTML=''; current=null; return; }
		current = poke;
		pokeName.textContent = capitalize(poke.name);
		pokeId.textContent = `#${poke.id}`;
		const sprite = (poke.sprites && (poke.sprites.other?.['official-artwork']?.front_default || poke.sprites.front_default)) || '';
		if (sprite) { pokeImage.src = sprite; pokeImage.style.display = ''; } else { pokeImage.style.display = 'none'; }
		pokeTypes.innerHTML = (poke.types||[]).map(t=>`<span class="badge">${capitalize(t.type.name)}</span>`).join(' ');
		// show pokeball for possible capture
		if (pokeballEl) { pokeballEl.style.display = ''; pokeballEl.classList.remove('hide'); }
	}

	function capitalize(s){ return s?.charAt(0).toUpperCase() + s?.slice(1) ?? s; }

	function captureCurrent(){ if (!current) return; const id = current.id; if (!pokedex[id]){ pokedex[id] = { id, name: current.name, sprite: current.sprites?.other?.['official-artwork']?.front_default || current.sprites?.front_default || '' }; saveStorage(); const img = pokeImage; img.classList.add('capture-anim'); setTimeout(()=>img.classList.remove('capture-anim'),700); renderPokedex(); } }

	// tentativa de captura: 30% de chance de fuga antes de capturar
	async function attemptCapture(){
        if (!current) return;

        // registrar uso de bola
        ballsUsed = (ballsUsed || 0) + 1;
        saveBallUsage();

        // a cada 10 bolas usadas, conceder 1 Great Ball ao inventário
        if (ballsUsed % 10 === 0){
            ballInventory.great = (ballInventory.great || 0) + 1;
            saveBallInventory();
            renderBallInventory();
            // notificar usuário
            setStatus('Você ganhou 1 Great Ball por usar 10 Pokébolas!');
            // pequena espera para permitir ver a mensagem antes da animação continuar
            await wait(600);
        }

        // show pokeball
        if (pokeballEl) { pokeballEl.style.display = ''; pokeballEl.classList.remove('hide'); pokeballEl.classList.add('spin','throw'); }
        setStatus('Lançando a Pokébola...');
        // wait a bit for animation
        await wait(600);
        // default flee chance
        let fleeChance = 0.30;
        let isLegendary = false;
        try{
            // consult species to detect legendary flag
            const species = await fetchSpecies(current.id || current.name);
            if (species && species.is_legendary) {
                fleeChance = 0.50;
                isLegendary = true;
            }
        }catch(e){ /* ignore */ }

        // apply ball modifier
        const ballMod = (BALL_TIERS[ballState.level]?.modifier) || 0;
        // Master Ball (modifier 1.0) guarantees capture
        let flee;
        if (ballMod >= 1.0) {
            flee = false;
        } else {
            const effectiveFlee = Math.max(0, fleeChance - ballMod);
            flee = Math.random() < effectiveFlee;
        }
        if (flee){
            setStatus('O Pokémon fugiu!');
            if (encounterStatus) { encounterStatus.classList.remove('status-caught'); encounterStatus.classList.add('status-flee'); }
            // clear encounter after short delay and then auto-encounter a novo Pokémon
            setTimeout(()=>{
                runAway();
                if (pokeballEl){ pokeballEl.classList.remove('spin','throw'); pokeballEl.classList.add('hide'); pokeballEl.style.display='none'; }
                if (encounterStatus) encounterStatus.classList.remove('status-flee');
                // auto-encounter next Pokémon
                setTimeout(()=>{ try{ encounterRandom(); }catch(e){} }, 400);
            }, 700);
            return;
        }
        // otherwise capture succeeds
        captureCurrent();
        // if it was legendary, increment counter
        if (typeof isLegendary !== 'undefined' && isLegendary){ legendaryCount = (legendaryCount||0) + 1; saveLegendaryCount(); renderLegendaryCount(); tryUpgradeBall(); }
        setStatus('Capturado!');
        if (encounterStatus) { encounterStatus.classList.remove('status-flee'); encounterStatus.classList.add('status-caught'); }
        // cleanup animation and auto-encounter a novo Pokémon depois de breve pausa
        setTimeout(()=>{
            if (pokeballEl){ pokeballEl.classList.remove('spin','throw'); pokeballEl.classList.add('hide'); pokeballEl.style.display='none'; }
            if (encounterStatus) encounterStatus.classList.remove('status-caught');
            // auto-encounter next Pokémon
            setTimeout(()=>{ try{ encounterRandom(); }catch(e){} }, 500);
        }, 700);
    }

	function setStatus(text){ if (!encounterStatus) return; encounterStatus.textContent = text; }

	function runAway(){ setStatus(''); current=null; renderEncounter(null); }

	async function encounterRandom(){ const id = randInt(1, totalCount); const data = await fetchPokemon(id); if (!data) return encounterRandom(); renderEncounter(data); // show pokeball ready
		if (pokeballEl) { pokeballEl.style.display='none'; }
	}
	async function encounterMultiple(n){ for(let i=0;i<n;i++){ await encounterRandom(); await wait(600); } }
	function wait(ms){ return new Promise(r=>setTimeout(r,ms)); }

	function renderPokedex(filter){
		totalCountEl.textContent = totalCount;
		const caught = Object.keys(pokedex).length; caughtCountEl.textContent = caught;
		const pct = Math.round((caught/totalCount)*100); progressBar.style.width = Math.min(100,pct)+'%';
		const query = (filter||'').toString().toLowerCase().trim();

		pageTotal = Math.max(1, Math.ceil(totalCount/pageSize));
		page = Math.max(1, Math.min(page, pageTotal));
		pageNumEl.textContent = page; pageTotalEl.textContent = pageTotal;

		const start = (page-1)*pageSize+1; const end = Math.min(totalCount, page*pageSize);
		pokedexEl.innerHTML = '';
		for(let id=start; id<=end; id++){
			const cell = document.createElement('div'); cell.className = 'dex-cell' + (pokedex[id] ? '' : ' empty'); cell.dataset.id = id;
			const name = pokedex[id]?.name ? capitalize(pokedex[id].name) : '—';
			const imgTag = pokedex[id]?.sprite ? `<img src="${pokedex[id].sprite}" alt="${name}">` : '';
			cell.innerHTML = `<div style="font-weight:600">#${id}</div>${imgTag}<div style="margin-top:6px">${name}</div>`;
			let visible = true;
			if (query) visible = (`${id}`.includes(query) || name.toLowerCase().includes(query) || (pokedex[id]?.name||'').includes(query));
			if (visible && typeFilter){ const p = cache[id]||null; if (p) visible = p.types.some(t=>t.type.name===typeFilter); }
			cell.style.display = visible ? '' : 'none';
			cell.addEventListener('click', async ()=>{
				if (pokedex[id]) showModalForCached(id); else { const d = await fetchPokemon(id); if (d){ renderEncounter(d); showModalWithData(d); } }
			});
			pokedexEl.appendChild(cell);
		}
	}

	async function fetchTotalCount(){ try{ const res = await fetch(`${API_BASE}/pokemon?limit=1`); if (!res.ok) return; const data = await res.json(); if (data.count) totalCount = data.count; totalCountEl.textContent = totalCount; }catch(e){ console.warn('Não foi possível obter contagem da API', e); } }

	async function fetchTypes(){ try{ const res = await fetch(`${API_BASE}/type`); if (!res.ok) return; const data = await res.json(); const types = data.results.map(r=>r.name); filterTypeSelect.innerHTML = '<option value="">Todos os tipos</option>' + types.map(t=>`<option value="${t}">${capitalize(t)}</option>`).join(''); }catch(e){ console.warn('Erro ao buscar tipos',e);} }

	function showModalWithData(p){ modalBody.innerHTML = renderPokemonDetailHtml(p); modal.setAttribute('aria-hidden','false'); }
	function showModalForCached(id){ const p = cache[id]||null; if (p) showModalWithData(p); else showModalWithData({ id, name: pokedex[id].name, sprites:{ other:{ 'official-artwork':{ front_default: pokedex[id].sprite } } }, types: [] }); }

	function renderPokemonDetailHtml(p){ const img = p.sprites?.other?.['official-artwork']?.front_default || p.sprites?.front_default || ''; const types = (p.types||[]).map(t=>`<span class="badge">${capitalize(t.type.name)}</span>`).join(' '); const abilities = (p.abilities||[]).map(a=>capitalize(a.ability.name)).join(', '); const stats = (p.stats||[]).map(s=>`<div style="display:flex;justify-content:space-between"><div>${capitalize(s.stat.name)}</div><div>${s.base_stat}</div></div>`).join(''); return `<div style="display:flex;gap:12px;align-items:flex-start"><div style="width:160px"><img src="${img}" style="width:100%"/></div><div style="flex:1"><h2>${capitalize(p.name)} <small style="color:#666">#${p.id}</small></h2><div>${types}</div><div style="margin-top:8px"><strong>Habilidades:</strong> ${abilities}</div><div style="margin-top:8px"><strong>Stats</strong>${stats}</div></div></div>`; }

	function exportPokedex(){ const blob = new Blob([JSON.stringify(pokedex,null,2)],{type:'application/json'}); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href=url; a.download='pokedex.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); }

	function importPokedexFile(file){ const reader = new FileReader(); reader.onload = e=>{ try{ const data = JSON.parse(e.target.result); for(const k of Object.keys(data)) pokedex[k]=data[k]; saveStorage(); renderPokedex(searchInput.value); }catch(err){ alert('Arquivo inválido'); } }; reader.readAsText(file); }

	function resetPokedex(){ if (!confirm('Resetar a Pokédex local? Isso removerá todos os registros salvos.')) return; pokedex={}; saveStorage(); renderPokedex(); }

	function bind(){
        btnEncounter.addEventListener('click', ()=>encounterRandom());
        btnRandom3.addEventListener('click', ()=>encounterMultiple(3));
        btnCatch.addEventListener('click', ()=>{ attemptCapture(); });
        btnRun.addEventListener('click', ()=>{ runAway(); });
        btnExport.addEventListener('click', ()=>exportPokedex());
        btnImport.addEventListener('click', ()=>importFile.click());
        btnReset.addEventListener('click', ()=>resetPokedex());
        importFile.addEventListener('change', e=>{ const f = e.target.files?.[0]; if (f) importPokedexFile(f); importFile.value=''; });
        searchInput.addEventListener('input', debounce(()=>{ page=1; renderPokedex(searchInput.value); },250));
        pageSizeSelect.addEventListener('change', ()=>{ pageSize = parseInt(pageSizeSelect.value,10)||48; page=1; renderPokedex(searchInput.value); });
        prevPageBtn.addEventListener('click', ()=>{ if (page>1){ page--; renderPokedex(searchInput.value); } });
        nextPageBtn.addEventListener('click', ()=>{ if (page<pageTotal){ page++; renderPokedex(searchInput.value); } });
        modalClose.addEventListener('click', ()=>{ modal.setAttribute('aria-hidden','true'); });
        modal.addEventListener('click', (e)=>{ if (e.target===modal) modal.setAttribute('aria-hidden','true'); });
        filterTypeSelect.addEventListener('change', ()=>{ typeFilter = filterTypeSelect.value; page=1; renderPokedex(searchInput.value); });

        // Global keyboard shortcuts:
        // E = encounter, C = capture, arrows = page navigation
        // ignore when typing in inputs/textareas or contenteditable elements
        window.addEventListener('keydown', (e)=>{
            const target = e.target;
            const tag = target && target.tagName ? target.tagName.toUpperCase() : '';
            if (tag === 'INPUT' || tag === 'TEXTAREA' || (target && target.isContentEditable)) return;

            const key = (e.key || '').toLowerCase();
            if (key === 'c') { attemptCapture(); e.preventDefault(); return; }
            if (key === 'e') { encounterRandom(); e.preventDefault(); return; }

            if (e.key === 'ArrowRight'){ if (page<pageTotal){ page++; renderPokedex(searchInput.value); } }
            if (e.key === 'ArrowLeft'){ if (page>1){ page--; renderPokedex(searchInput.value); } }
        });
    }

	async function init(){ loadCache(); loadLegendaryCount(); loadBallState(); loadBallUsage(); loadBallInventory(); pokedex = loadStorage()||{}; await fetchTotalCount(); await fetchTypes(); bind(); renderLegendaryCount(); renderBallState(); renderBallInventory(); renderPokedex(); }


	window.addEventListener('load', init);

})();

