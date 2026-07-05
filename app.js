/* ==========================================================================
   FAST GYM — lógica do app
   Tudo roda localmente: sem servidor, sem login, sem banco de dados.
   Dados de treino vêm de dados.json (extraído da planilha original).
   Histórico, carga e tema ficam salvos no localStorage do navegador.
   ========================================================================== */

(() => {
  "use strict";

  // Trava contra dupla execução: se este script rodar mais de uma vez na
  // mesma página (ex: tag <script> duplicada, injeção por uma ferramenta de
  // prévia/hot-reload), a segunda execução para aqui — garante que existe
  // só uma árvore de listeners e um único ciclo de renderização ativo.
  if (window.__FASTGYM_BOOTED) {
    console.warn("[FAST GYM] app.js já estava carregado — segunda execução ignorada.");
    return;
  }
  window.__FASTGYM_BOOTED = true;

  // Rede de segurança: qualquer erro síncrono (ex: elemento com id errado),
  // qualquer exceção não tratada, ou qualquer Promise rejeitada sem .catch
  // deve interromper a inicialização e mostrar uma mensagem amigável na
  // tela, em vez de deixar o app travado na tela de carregamento sem
  // nenhuma pista visível do que aconteceu.
  function mostrarErroFatal(origem, detalhe) {
    console.error("[FAST GYM] Erro fatal (" + origem + "):", detalhe);
    try {
      const loading = document.getElementById("loadingScreen");
      const app = document.getElementById("app");
      if (loading) loading.hidden = true;
      if (app) {
        app.hidden = false;
        app.innerHTML =
          '<div style="padding:32px 20px;max-width:480px;margin:0 auto;font-family:sans-serif;">' +
          '<h2 style="margin:0 0 12px;">Não foi possível carregar o FAST GYM</h2>' +
          '<p style="color:#666;line-height:1.5;">Ocorreu um erro inesperado ao iniciar o aplicativo. ' +
          "Recarregue a página. Se o problema continuar, verifique se todos os arquivos " +
          "(index.html, style.css, app.js, dados.js) estão na mesma pasta.</p>" +
          '<p style="color:#999;font-size:12px;margin-top:20px;">Detalhe técnico: ' + String(detalhe) + "</p>" +
          "</div>";
      }
    } catch (e2) {
      /* se nem isso funcionar, não há mais nada a fazer no lado do app */
    }
  }

  window.addEventListener("error", (event) => {
    mostrarErroFatal("window.onerror", event.error ? event.error.message || event.error : event.message);
  });

  window.addEventListener("unhandledrejection", (event) => {
    mostrarErroFatal("promise não tratada", event.reason ? (event.reason.message || event.reason) : event.reason);
  });

  const STORAGE_HISTORY = "fastgym_history_v1";
  const STORAGE_THEME = "fastgym_theme";
  const STORAGE_SESSIONS = "fastgym_sessions_v1";

  const RING_CIRCUMFERENCE = 2 * Math.PI * 90; // r=90 no SVG do cronômetro

  const ICON_DUMBBELL =
    '<svg viewBox="0 0 24 24" fill="none"><path d="M2 10.5h1.5v3H2zM5 8h2v8H5zM17 8h2v8h-2zM20.5 10.5H22v3h-1.5zM8 11.2h8v1.6H8z" fill="currentColor"/></svg>';
  const ICON_RUN =
    '<svg viewBox="0 0 24 24" fill="none"><path d="M13.5 4.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM6 21l2.6-4.2-1.7-1.6.9-4.4L5 12.6V17H3v-5.8l4.6-2.3.1-.1 2.4-1a1.6 1.6 0 0 1 2 .5l1.4 2 2.5 1 -.7 1.9-3-.9-1.3 1.8 2.6 2.4L15 21h-2l-2-4-2.2 1.6L8 21z" fill="currentColor"/></svg>';
  const ICON_HISTORY =
    '<svg viewBox="0 0 24 24" fill="none"><path d="M12 7v5l3.5 2M20 12a8 8 0 1 1-2.3-5.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /** @type {{programa:string,pse:any[],diaDescanso:string,semanas:any[]}} */
  let dados = null;

  // Estado de navegação
  const state = {
    view: "home",
    weekNum: null,
    dayIndex: null,
    items: [],          // [{tipo:'aquecimento'|'forca'|'corrida', ...}]
    itemIndex: 0,
    workoutStartTs: null,
    setState: null,      // estado do exercício/aquecimento atual em exibição
  };

  let restTimerHandle = null;

  // ------------------------------------------------------------------
  // Utilidades
  // ------------------------------------------------------------------

  function slugify(str) {
    return String(str)
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "");
  }

  function todayBR() {
    const d = new Date();
    return d.toLocaleDateString("pt-BR");
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* armazenamento indisponível: segue sem quebrar o treino */
    }
  }

  function vibrateTick() {
    try {
      if (navigator.vibrate) navigator.vibrate(12);
    } catch (e) { /* ignora se não suportado */ }
  }

  // Converte textos de descanso da planilha ("1min", "1:30min", "3min PSE 2-3")
  // no total de segundos para o cronômetro.
  function parseDescansoSegundos(texto) {
    if (!texto) return 0;
    const mmss = texto.match(/(\d+):(\d+)\s*min/i);
    if (mmss) return parseInt(mmss[1], 10) * 60 + parseInt(mmss[2], 10);
    const min = texto.match(/(\d+(?:\.\d+)?)\s*min/i);
    if (min) return Math.round(parseFloat(min[1]) * 60);
    const seg = texto.match(/(\d+)\s*s/i);
    if (seg) return parseInt(seg[1], 10);
    return 0;
  }

  function formatMMSS(totalSeconds) {
    const t = Math.max(0, totalSeconds);
    const m = Math.floor(t / 60);
    const s = t % 60;
    return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function formatDuracao(totalSeconds) {
    const m = Math.round(totalSeconds / 60);
    if (m < 1) return "menos de 1 min";
    if (m === 1) return "1 minuto";
    return m + " minutos";
  }

  // ------------------------------------------------------------------
  // Histórico (localStorage)
  // ------------------------------------------------------------------

  function getHistoryFor(chave) {
    const all = loadJSON(STORAGE_HISTORY, {});
    const list = all[chave];
    return list && list.length ? list[list.length - 1] : null;
  }

  function pushHistory(chave, entry) {
    const all = loadJSON(STORAGE_HISTORY, {});
    if (!all[chave]) all[chave] = [];
    all[chave].push(entry);
    if (all[chave].length > 20) all[chave] = all[chave].slice(-20);
    saveJSON(STORAGE_HISTORY, all);
  }

  // ------------------------------------------------------------------
  // Elementos da UI
  // ------------------------------------------------------------------

  const el = {
    loadingScreen: document.getElementById("loadingScreen"),
    appRoot: document.getElementById("app"),
    btnBack: document.getElementById("btnBack"),
    btnTheme: document.getElementById("btnTheme"),
    topbarTitle: document.getElementById("topbarTitle"),
    programTitle: document.getElementById("programTitle"),
    viewHome: document.getElementById("view-home"),
    viewDays: document.getElementById("view-days"),
    viewWorkout: document.getElementById("view-workout"),
    viewDone: document.getElementById("view-done"),
    weekGrid: document.getElementById("weekGrid"),
    dayList: document.getElementById("dayList"),
    blockBadge: document.getElementById("blockBadge"),
    daysTitle: document.getElementById("daysTitle"),
    progressSegments: document.getElementById("progressSegments"),
    workoutCard: document.getElementById("workoutCard"),
    doneSub: document.getElementById("doneSub"),
    doneStats: document.getElementById("doneStats"),
    btnHome: document.getElementById("btnHome"),
    restOverlay: document.getElementById("restOverlay"),
    restTime: document.getElementById("restTime"),
    restRingFg: document.getElementById("restRingFg"),
    restNext: document.getElementById("restNext"),
    btnSkipRest: document.getElementById("btnSkipRest"),
    btnAddRest: document.getElementById("btnAddRest"),
    confirmOverlay: document.getElementById("confirmOverlay"),
    btnConfirmExit: document.getElementById("btnConfirmExit"),
    btnCancelExit: document.getElementById("btnCancelExit"),
  };

  function showView(name) {
    state.view = name;
    el.viewHome.hidden = name !== "home";
    el.viewDays.hidden = name !== "days";
    el.viewWorkout.hidden = name !== "workout";
    el.viewDone.hidden = name !== "done";
    el.btnBack.hidden = name === "home";
    const titles = { home: "FAST GYM", days: "Semana " + state.weekNum, workout: "Semana " + state.weekNum, done: "FAST GYM" };
    el.topbarTitle.textContent = titles[name] || "FAST GYM";
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------
  // Tela 1: escolher semana
  // ------------------------------------------------------------------

  function renderHome() {
    if (dados.programa) el.programTitle.textContent = dados.programa;
    el.weekGrid.innerHTML = "";
    dados.semanas.forEach((semana) => {
      const btn = document.createElement("button");
      btn.className = "week-btn";
      btn.innerHTML =
        '<span class="num">' + semana.numero + "</span>" +
        '<span class="lbl">Semana</span>' +
        '<span class="bloco">' + semana.bloco + "</span>";
      btn.addEventListener("click", () => openWeek(semana.numero));
      el.weekGrid.appendChild(btn);
    });
    showView("home");
  }

  // ------------------------------------------------------------------
  // Tela 2: escolher dia da semana
  // ------------------------------------------------------------------

  function openWeek(numero) {
    state.weekNum = numero;
    const semana = dados.semanas.find((s) => s.numero === numero);
    el.blockBadge.textContent = semana.bloco;
    el.daysTitle.textContent = "Semana " + numero + " · dias de treino";
    el.dayList.innerHTML = "";
    semana.dias.forEach((dia, idx) => {
      const temCorrida = dia.exercicios.some((e) => e.tipo === "corrida");
      const btn = document.createElement("button");
      btn.className = "day-btn" + (temCorrida ? " has-run" : "");
      btn.innerHTML =
        '<span class="day-btn-left">' +
        '<span class="day-btn-icon">' + (temCorrida ? ICON_RUN : ICON_DUMBBELL) + "</span>" +
        '<span><span class="day-name">' + dia.nome + '</span>' +
        '<span class="day-foco">' + dia.foco + "</span></span>" +
        "</span>" +
        '<span class="day-arrow"><svg viewBox="0 0 24 24" width="20" height="20"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
      btn.addEventListener("click", () => openDay(numero, idx));
      el.dayList.appendChild(btn);
    });
    showView("days");
  }

  // ------------------------------------------------------------------
  // Tela 3: execução do treino
  // ------------------------------------------------------------------

  function openDay(weekNum, dayIndex) {
    const semana = dados.semanas.find((s) => s.numero === weekNum);
    const dia = semana.dias[dayIndex];

    state.weekNum = weekNum;
    state.dayIndex = dayIndex;
    state.items = [{ tipo: "aquecimento", nome: dia.aquecimento, diaNome: dia.nome, diaFoco: dia.foco }];

    // gera chaves de histórico estáveis por ocorrência dentro do dia
    const ocorrencias = {};
    dia.exercicios.forEach((ex) => {
      const base = slugify(ex.nome);
      const n = ocorrencias[base] || 0;
      ocorrencias[base] = n + 1;
      state.items.push(Object.assign({}, ex, { chave: base + "-" + n, diaNome: dia.nome }));
    });

    state.itemIndex = 0;
    state.workoutStartTs = Date.now();
    renderProgressSegments();
    renderCurrentItem();
    showView("workout");
  }

  function renderProgressSegments() {
    el.progressSegments.innerHTML = "";
    state.items.forEach(() => {
      const seg = document.createElement("div");
      seg.className = "progress-seg";
      seg.innerHTML = '<div class="fill"></div>';
      el.progressSegments.appendChild(seg);
    });
    updateProgress();
  }

  function updateProgress() {
    const segs = el.progressSegments.children;
    for (let i = 0; i < segs.length; i++) {
      segs[i].classList.remove("done", "current");
      if (i < state.itemIndex) segs[i].classList.add("done");
      else if (i === state.itemIndex) segs[i].classList.add("current");
    }
  }

  function renderCurrentItem() {
    updateProgress();
    const item = state.items[state.itemIndex];
    if (!item) {
      finishWorkout();
      return;
    }
    if (item.tipo === "aquecimento") {
      renderAquecimento(item);
    } else {
      renderExercicio(item);
    }
  }

  function renderAquecimento(item) {
    el.workoutCard.innerHTML =
      '<div class="ex-card">' +
      '<div class="ex-kicker-row"><span class="ex-type-icon">' + ICON_DUMBBELL + '</span><p class="ex-kicker">' + item.diaNome + " · Aquecimento</p></div>" +
      '<h2 class="ex-name">' + item.nome + "</h2>" +
      '<p class="warmup-text">Faça a rotina de aquecimento antes de começar os exercícios.</p>' +
      '<button class="btn-primary" id="btnStart">Começar treino</button>' +
      "</div>";
    document.getElementById("btnStart").addEventListener("click", goNext);
  }

  function renderExercicio(item) {
    const isForca = item.tipo === "forca";
    const totalSets = item.series;

    // estado local (por render) dos sets/intervalos deste exercício
    if (!state.setState || state.setState.chave !== item.chave) {
      state.setState = {
        chave: item.chave,
        atual: 0,
        obs: "",
        sets: Array.from({ length: totalSets }, () => ({ valor: "", reps: "", done: false })),
      };
    }
    const s = state.setState;

    const hist = getHistoryFor(item.chave);
    let historyHtml = "";
    if (hist) {
      const preenchidos = hist.sets.filter((x) => x.valor || x.reps);
      if (preenchidos.length) {
        const resumo = isForca
          ? preenchidos.map((x) => x.valor + "kg" + (x.reps ? "×" + x.reps : "")).join(" · ")
          : preenchidos.map((x) => x.valor + " km/h").join(" · ");
        const rotulo = isForca ? "Último treino" : "Última vez";
        historyHtml =
          '<div class="history-box">' + ICON_HISTORY + "<span>" + rotulo + " <strong>" + hist.data + "</strong> — " + resumo + "</span></div>";
      }
    }

    const tags = [
      '<span class="tag">' + item.series + "x " + item.repeticoes + "</span>",
    ];
    if (item.descanso) tags.push('<span class="tag">Descanso ' + item.descanso + "</span>");
    if (isForca && item.esforco) tags.push('<span class="tag tag-effort">' + item.esforco + "</span>");

    let setsHtml = "";
    for (let i = 0; i < totalSets; i++) {
      const visible = i <= s.atual;
      if (!visible) continue;
      const set = s.sets[i];
      const label = isForca ? "Série " + (i + 1) + " de " + totalSets : "Intervalo " + (i + 1) + " de " + totalSets;
      const fieldALabel = isForca ? "Carga (kg)" : "Velocidade (km/h)";
      const fieldBLabel = "Reps realizadas";
      setsHtml +=
        '<div class="set-row' + (set.done ? " done" : "") + '" data-idx="' + i + '">' +
        '<div class="set-row-head"><span class="set-badge">' + (set.done ? "✓" : i + 1) + '</span><span class="set-label">' + label + "</span></div>" +
        '<div class="set-inputs">' +
        '<div class="field"><label>' + fieldALabel + '</label><input type="number" inputmode="decimal" class="inp-valor" value="' + set.valor + '" ' + (set.done ? "disabled" : "") + "></div>" +
        (isForca
          ? '<div class="field"><label>' + fieldBLabel + '</label><input type="number" inputmode="numeric" class="inp-reps" value="' + set.reps + '" ' + (set.done ? "disabled" : "") + "></div>"
          : "") +
        "</div>" +
        '<label class="check-row"><input type="checkbox" class="chk-done" ' + (set.done ? "checked disabled" : "") + '><span>' + (isForca ? "Série concluída" : "Intervalo concluído") + "</span></label>" +
        "</div>";
    }

    const typeIcon = isForca ? ICON_DUMBBELL : ICON_RUN;
    const typeIconClass = isForca ? "" : " run";

    el.workoutCard.innerHTML =
      '<div class="ex-card">' +
      '<div class="ex-kicker-row"><span class="ex-type-icon' + typeIconClass + '">' + typeIcon + '</span><p class="ex-kicker">' + item.diaNome + " · Exercício " + state.itemIndex + " de " + (state.items.length - 1) + "</p></div>" +
      '<h2 class="ex-name">' + item.nome + "</h2>" +
      '<div class="ex-tags">' + tags.join("") + "</div>" +
      historyHtml +
      setsHtml +
      '<div class="obs-field"><label>Observações (opcional)</label><textarea id="obsInput" placeholder="Ex: ajustar banco, dor no joelho, etc.">' + s.obs + "</textarea></div>" +
      '<button class="btn-primary" id="btnNext">Próximo exercício</button>' +
      "</div>";

    // liga os eventos das linhas de série visíveis
    el.workoutCard.querySelectorAll(".set-row").forEach((row) => {
      const idx = parseInt(row.dataset.idx, 10);
      const inpValor = row.querySelector(".inp-valor");
      const inpReps = row.querySelector(".inp-reps");
      const chk = row.querySelector(".chk-done");
      if (inpValor) inpValor.addEventListener("input", () => (s.sets[idx].valor = inpValor.value));
      if (inpReps) inpReps.addEventListener("input", () => (s.sets[idx].reps = inpReps.value));
      chk.addEventListener("change", () => {
        if (!chk.checked || s.sets[idx].done) return;
        s.sets[idx].done = true;
        vibrateTick();
        onSetConcluida(item, idx, totalSets);
      });
    });

    document.getElementById("obsInput").addEventListener("input", (e) => (s.obs = e.target.value));
    document.getElementById("btnNext").addEventListener("click", () => goToNextExercise(item));
  }

  function onSetConcluida(item, idx, totalSets) {
    const restSeg = parseDescansoSegundos(item.descanso);
    const isLast = idx >= totalSets - 1;
    if (!isLast) {
      state.setState.atual = idx + 1;
    }
    if (!isLast && restSeg > 0) {
      const nextLabel = item.tipo === "forca" ? "Próxima série" : "Próximo intervalo";
      startRestTimer(restSeg, nextLabel, () => renderExercicio(item));
    } else {
      renderExercicio(item);
    }
  }

  function goToNextExercise(item) {
    // salva o progresso do exercício atual no histórico
    const s = state.setState;
    const setsPreenchidos = s.sets.filter((x) => x.valor || x.reps || x.done);
    if (setsPreenchidos.length > 0) {
      pushHistory(item.chave, {
        data: todayBR(),
        semana: state.weekNum,
        dia: item.diaNome,
        sets: s.sets.map((x) => ({ valor: x.valor, reps: x.reps })),
        obs: s.obs,
      });
    }
    state.setState = null;
    goNext();
  }

  function goNext() {
    state.itemIndex += 1;
    renderCurrentItem();
  }

  function finishWorkout() {
    const elapsedSec = Math.round((Date.now() - state.workoutStartTs) / 1000);
    const diaNome = state.items[0] ? state.items[0].diaNome : "";
    const sessions = loadJSON(STORAGE_SESSIONS, []);
    sessions.push({ data: todayBR(), semana: state.weekNum, dia: diaNome, duracaoSeg: elapsedSec });
    saveJSON(STORAGE_SESSIONS, sessions.slice(-50));

    el.doneSub.textContent = "Semana " + state.weekNum + " · " + diaNome;
    el.doneStats.textContent = "Tempo de treino: " + formatDuracao(elapsedSec);
    showView("done");
  }

  // ------------------------------------------------------------------
  // Cronômetro de descanso
  // ------------------------------------------------------------------

  function setRing(remaining, total) {
    const ratio = total > 0 ? Math.max(0, Math.min(1, remaining / total)) : 0;
    const offset = RING_CIRCUMFERENCE * (1 - ratio);
    el.restRingFg.style.strokeDashoffset = String(offset);
  }

  function startRestTimer(totalSeconds, nextLabel, onDone) {
    let remaining = totalSeconds;
    let ringTotal = totalSeconds;
    el.restTime.textContent = formatMMSS(remaining);
    el.restNext.textContent = nextLabel;
    el.restRingFg.style.transition = "none";
    setRing(remaining, ringTotal);
    // força recálculo antes de reativar a transição suave
    requestAnimationFrame(() => {
      el.restRingFg.style.transition = "";
    });
    el.restOverlay.hidden = false;
    requestWakeLock();

    function finish() {
      clearInterval(restTimerHandle);
      restTimerHandle = null;
      el.restOverlay.hidden = true;
      notifyRestEnd();
      releaseWakeLock();
      onDone();
    }

    el.btnSkipRest.onclick = finish;
    el.btnAddRest.onclick = () => {
      remaining += 15;
      if (remaining > ringTotal) ringTotal = remaining;
      el.restTime.textContent = formatMMSS(remaining);
      setRing(remaining, ringTotal);
    };

    restTimerHandle = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        finish();
        return;
      }
      el.restTime.textContent = formatMMSS(remaining);
      setRing(remaining, ringTotal);
    }, 1000);
  }

  function notifyRestEnd() {
    try {
      if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
    } catch (e) { /* ignora se não suportado */ }
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.42);
      osc.onended = () => ctx.close();
    } catch (e) { /* áudio pode ser bloqueado antes de interação do usuário */ }
  }

  // Mantém a tela acesa durante o descanso, quando suportado
  let wakeLock = null;
  async function requestWakeLock() {
    try {
      if ("wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    } catch (e) { /* segue sem wake lock */ }
  }
  function releaseWakeLock() {
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  // ------------------------------------------------------------------
  // Navegação (voltar) e tema
  // ------------------------------------------------------------------

  el.btnBack.addEventListener("click", () => {
    if (state.view === "days") renderHome();
    else if (state.view === "workout") openConfirmModal();
    else if (state.view === "done") renderHome();
  });

  function openConfirmModal() {
    el.confirmOverlay.hidden = false;
  }
  function closeConfirmModal() {
    el.confirmOverlay.hidden = true;
  }
  el.btnConfirmExit.addEventListener("click", () => {
    closeConfirmModal();
    renderHome();
  });
  el.btnCancelExit.addEventListener("click", closeConfirmModal);

  el.btnHome.addEventListener("click", renderHome);

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    saveJSON(STORAGE_THEME, theme);
  }

  el.btnTheme.addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-theme") || "light";
    applyTheme(current === "dark" ? "light" : "dark");
  });

  // ------------------------------------------------------------------
  // Inicialização
  // ------------------------------------------------------------------

  function initTheme() {
    const saved = loadJSON(STORAGE_THEME, null);
    if (saved) {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) {
      applyTheme("dark");
    }
  }

  function registerServiceWorker() {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./service-worker.js").catch(() => {
        /* funcionamento offline pode não estar disponível neste contexto (ex: file://) */
      });
    }
  }

  function hideLoadingScreen() {
    el.appRoot.hidden = false;
    el.loadingScreen.classList.add("fade-out");
    setTimeout(() => { el.loadingScreen.hidden = true; }, 400);
  }

  // Os dados do treino vêm de dados.js (window.FASTGYM_DATA), carregado via
  // <script> normal no index.html — não por fetch(). Isso é proposital:
  // abrindo o index.html direto (duplo clique, file://), o navegador bloqueia
  // fetch() de arquivos locais por CORS, o que deixava o app travado na tela
  // de carregamento. Uma variável global setada por <script> não tem esse
  // problema e funciona tanto em file:// quanto em http(s)://.
  async function carregarDados() {
    if (window.FASTGYM_DATA) return window.FASTGYM_DATA;
    // Fallback (ex: alguém removeu dados.js mas manteve dados.json num servidor http):
    const resp = await fetch("dados.json");
    return await resp.json();
  }

  async function init() {
    initTheme();
    try {
      dados = await carregarDados();
      if (!dados || !Array.isArray(dados.semanas) || dados.semanas.length === 0) {
        throw new Error("dados.js/dados.json vazio ou em formato inesperado");
      }
    } catch (e) {
      el.appRoot.hidden = false;
      el.loadingScreen.hidden = true;
      el.viewHome.innerHTML =
        '<p class="view-title">Não foi possível carregar os dados do treino.</p>' +
        '<p style="color:var(--text-muted);font-size:14px;">Verifique se o arquivo dados.js está na mesma pasta do index.html.</p>';
      showView("home");
      return;
    }
    renderHome();
    hideLoadingScreen();
    registerServiceWorker();
  }

  init();
})();
