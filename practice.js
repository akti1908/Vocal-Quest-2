(function () {
  const names = ["До","До♯","Ре","Ре♯","Ми","Фа","Фа♯","Соль","Соль♯","Ля","Ля♯","Си"];
  let run = null;
  const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const midiName = (midi) => `${names[((midi % 12) + 12) % 12]} ${Math.floor(midi / 12) - 1}`;

  const ranges = [[48,50],[50,52],[52,53],[53,55],[55,57],[57,59],[59,60],[60,62],[62,64],[64,65],[65,67],[67,69]];

  function getPracticeState(id) {
    try { return JSON.parse(localStorage.getItem(`vq2-practice-${id}`)) || {level:1,successRuns:0}; }
    catch { return {level:1,successRuns:0}; }
  }

  function newRun(id) {
    const state=getPracticeState(id), level=Math.max(1,Math.min(ranges.length,state.level||1)), [low,high]=ranges[level-1];
    const root=low+Math.floor(Math.random()*(high-low+1));
    const targets = id === "transition" ? [root, Math.min(high+2,root+[1,2,3,4][Math.floor(Math.random()*4)])]
      : id === "melody" ? [root, Math.max(low,root-1), Math.min(high,root+1)]
      : [root];
    return {id,level,targets,index:0,score:0,liveMidi:null,liveHz:null,holdMs:0,holdStart:0,rhythmPattern:[1,0,1,1,0,1,0,1],hits:[],lastHit:0,levelState:state};
  }

  function overview() {
    const items = [
      ["note","Попади в ноту","Послушай эталон и спой ту же высоту."],
      ["transition","Переход между нотами","Точно перейди с одной ноты на другую."],
      ["melody","Повтори мелодию","Повторяй короткую последовательность по нотам."],
      ["rhythm","Повтори ритм голосом","Прослушай рисунок и повтори его голосом на одной ноте."],
      ["hold","Удержи ноту","Удерживай нужную частоту в узком диапазоне одну секунду."],
    ];
    return `<section class="practice-overview"><p class="theory-intro">Упражнения анализируют высоту в герцах и показывают попадание в цель. Начальный диапазон — третья октава; сложность растёт постепенно. Микрофонный звук обрабатывается локально и не сохраняется.</p><div class="practice-grid">${items.map(([id,title,desc])=>{const state=getPracticeState(id);return `<button class="practice-card" data-practice="${id}" type="button"><span class="eyebrow">Уровень ${state.level||1} · вокальная практика</span><h2>${title}</h2><p>${desc}</p><b>Начать →</b></button>`;}).join("")}</div></section>`;
  }

  function view() {
    const titles={note:"Попади в ноту",transition:"Переход между нотами",melody:"Повтори мелодию",rhythm:"Повтори ритм голосом",hold:"Удержи ноту"};
    const isRhythm=run.id==="rhythm", target=run.targets[run.index];
    return `<section class="practice-game"><button class="back-button" data-practice-back type="button">← Все упражнения</button><header class="lesson-header"><span class="eyebrow">${titles[run.id]} · уровень ${run.level}${run.targets.length>1?` · нота ${run.index+1} из ${run.targets.length}`:""}</span><h2>${isRhythm?"Послушай и повтори рисунок":`Цель: ${midiName(target)} · ${frequency(target).toFixed(1)} Гц`}</h2><p>${isRhythm?"После эталона повтори ритм голосом, удерживая целевую высоту.":"Слушай эталон и пой. Полоса покажет текущую частоту и попадание в коридор ±1,5 Гц на одну секунду."}</p></header>
      <div class="practice-target"><div class="live-note" data-live-note>— Гц</div><div class="live-cents" data-live-cents>Микрофон выключен</div><div class="pitch-meter" data-pitch-meter><span class="pitch-meter-center"></span><span class="pitch-target-zone"></span><span class="pitch-marker" data-pitch-marker></span></div><div class="pitch-meter-labels"><span>${(frequency(target)-12).toFixed(0)} Гц</span><span>цель ${frequency(target).toFixed(1)} ±1,5 Гц</span><span>${(frequency(target)+12).toFixed(0)} Гц</span></div><div class="hold-track"><span data-hold-progress></span></div></div>
      <div class="practice-controls"><button class="primary-button" data-practice-demo type="button">▶ ${isRhythm?"Слушать ритм":"Слушать эталон"}</button><button class="primary-button" data-practice-enable type="button">Включить микрофон</button>${isRhythm?`<button class="primary-button" data-practice-record type="button" disabled>Записать повтор</button>`:""}</div>
      <p class="practice-feedback" data-practice-feedback role="status">Разреши доступ к микрофону, чтобы начать.</p></section>`;
  }

  function playReference() {
    const Ctx=window.AudioContext||window.webkitAudioContext;
    run.audio ||= new Ctx();
    if(run.audio.state==="suspended")run.audio.resume();
    const tone=(midi,time,duration=.45,wave="sine")=>{const o=run.audio.createOscillator(),g=run.audio.createGain();o.type=wave;o.frequency.value=frequency(midi);g.gain.setValueAtTime(.0001,time);g.gain.exponentialRampToValueAtTime(.2,time+.02);g.gain.exponentialRampToValueAtTime(.0001,time+duration);o.connect(g).connect(run.audio.destination);o.start(time);o.stop(time+duration+.02);};
    const now=run.audio.currentTime+.08;
    if(run.id==="rhythm"){run.rhythmPattern.forEach((hit,i)=>{if(hit)tone(run.targets[0],now+i*.32,.1,"triangle");});return;}
    if(run.id==="melody"){run.targets.forEach((n,i)=>tone(n,now+i*.62));return;}
    if(run.id==="transition"){tone(run.targets[0],now);tone(run.targets[1],now+.68);return;}
    tone(run.targets[run.index],now);
  }

  function detectPitch(buffer, sampleRate) {
    let rms=0; for(let i=0;i<buffer.length;i++)rms+=buffer[i]*buffer[i]; rms=Math.sqrt(rms/buffer.length);
    if(rms<.012)return {rms,pitch:null};
    const minLag=Math.floor(sampleRate/900), maxLag=Math.min(Math.floor(sampleRate/65),buffer.length/2);
    let bestLag=-1,best=-1;
    for(let lag=minLag;lag<=maxLag;lag++){
      let corr=0; for(let i=0;i<buffer.length-lag;i+=2)corr+=buffer[i]*buffer[i+lag];
      if(corr>best){best=corr;bestLag=lag;}
    }
    const pitch=bestLag>0?sampleRate/bestLag:null;
    return {rms,pitch:pitch&&pitch<1000?pitch:null};
  }

  function monitor() {
    if(!run?.analyser)return;
    const buffer=new Float32Array(run.analyser.fftSize); run.analyser.getFloatTimeDomainData(buffer);
    const {rms,pitch}=detectPitch(buffer,run.audio.sampleRate), now=performance.now();
    const live=run.container.querySelector("[data-live-note]");
    if(pitch){
      const midi=Math.round(69+12*Math.log2(pitch/440));
      run.liveMidi=midi;run.liveHz=pitch;live.textContent=`${pitch.toFixed(1)} Гц`;run.container.querySelector("[data-live-cents]").textContent=`Нота ${midiName(midi)}`;
      const targetHz=frequency(run.targets[run.index]), errorHz=pitch-targetHz, matched=Math.abs(errorHz)<=1.5;
      const marker=run.container.querySelector("[data-pitch-marker]"), position=Math.max(0,Math.min(100,50+errorHz/24*100));marker.style.left=`${position}%`;marker.classList.toggle("is-in-range",matched);
      if(matched){if(!run.holdStart)run.holdStart=now;run.holdMs=now-run.holdStart;run.container.querySelector("[data-practice-feedback]").textContent=`В диапазоне · ${Math.min(1,run.holdMs/1000).toFixed(1)} / 1,0 с`;run.container.querySelector("[data-hold-progress]").style.width=`${Math.min(100,run.holdMs/10)}%`;if(run.holdMs>=1000&&!run.targetScored&&run.id!=="rhythm"){completeTarget();if(!run)return;}}
      else {run.holdStart=0;run.holdMs=0;run.container.querySelector("[data-practice-feedback]").textContent=`${errorHz>0?"Выше":"Ниже"} цели на ${Math.abs(errorHz).toFixed(1)} Гц`;run.container.querySelector("[data-hold-progress]").style.width="0%";}
    } else {run.liveMidi=null;run.liveHz=null;live.textContent="— Гц";run.container.querySelector("[data-live-cents]").textContent="Жду голос";run.holdStart=0;run.holdMs=0;run.container.querySelector("[data-hold-progress]").style.width="0%";}
    if(run.captureRhythm&&rms>.04&&now-run.lastHit>180){run.hits.push(now-run.captureStart);run.lastHit=now;}
    run.timer=setTimeout(monitor,90);
  }

  async function enableMic(container) {
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      run.stream=stream;run.audio ||= new (window.AudioContext||window.webkitAudioContext)();
      const source=run.audio.createMediaStreamSource(stream);run.analyser=run.audio.createAnalyser();run.analyser.fftSize=2048;source.connect(run.analyser);
      container.querySelector("[data-practice-enable]").disabled=true;
      container.querySelector("[data-practice-record]")?.removeAttribute("disabled");
      container.querySelector("[data-practice-feedback]").textContent="Микрофон включён. Спой в комфортной громкости.";
      playReference();
      monitor();
    } catch(error) {
      container.querySelector("[data-practice-feedback]").textContent=error.name==="NotAllowedError"?"Нет доступа к микрофону. Проверь разрешение Windows для Vocal Quest 2.":"Не удалось включить микрофон. Проверь, подключён ли он.";
    }
  }

  function stop() {
    if(run?.timer)clearTimeout(run.timer);
    run?.stream?.getTracks().forEach(track=>track.stop());
    if(run?.audio)run.audio.close();
    run=null;
  }

  function updateTargetDisplay() {
    const target=run.targets[run.index], hz=frequency(target);
    run.container.querySelector(".lesson-header h2").textContent=`Цель: ${midiName(target)} · ${hz.toFixed(1)} Гц`;
    run.container.querySelector(".lesson-header .eyebrow").textContent=`${run.id==="transition"?"Переход между нотами":run.id==="melody"?"Повтори мелодию":"Попади в ноту"} · уровень ${run.level}${run.targets.length>1?` · нота ${run.index+1} из ${run.targets.length}`:""}`;
    run.container.querySelector(".pitch-meter-labels").innerHTML=`<span>${(hz-12).toFixed(0)} Гц</span><span>цель ${hz.toFixed(1)} ±1,5 Гц</span><span>${(hz+12).toFixed(0)} Гц</span>`;
    run.container.querySelector("[data-hold-progress]").style.width="0%";
  }

  function completeTarget() {
    if(!run||run.targetScored)return;
    run.targetScored=true;run.score++;
    if(run.index<run.targets.length-1){
      run.index++;run.targetScored=false;run.holdStart=0;run.holdMs=0;
      updateTargetDisplay();
      run.container.querySelector("[data-practice-feedback]").textContent="Отлично! Новая целевая нота — слушай эталон и переходи к ней.";
      playReference();
    } else finish(run.container,run.callbacks,run.score,run.targets.length,run.id==="melody"?"Повтор мелодии":run.id==="hold"?"Удержание ноты":"Попадание в ноты");
  }

  function finish(container, callbacks, score, total, label) {
    const passed=score/total>=.8, state=run.levelState;
    state.successRuns=passed?(state.successRuns||0)+1:0;
    let levelMessage="";
    if(state.successRuns>=3&&run.level<ranges.length){state.level=run.level+1;state.successRuns=0;levelMessage=` Открыт уровень ${state.level}: диапазон расширен.`;}
    else {state.level=run.level;if(passed)levelMessage=` Ещё ${3-state.successRuns} успешных раунда до расширения диапазона.`;}
    localStorage.setItem(`vq2-practice-${run.id}`,JSON.stringify(state));
    const reward=callbacks.award({activityId:`practice-${run.id}`,label:`Практика · ${label}`,difficulty:run.id==="melody"?5:run.id==="rhythm"?4:3,correct:score,total});
    stop();
    container.innerHTML=`<section class="ear-result"><span class="eyebrow">Упражнение завершено · уровень практики ${state.level}</span><h2>Результат: ${score} из ${total}</h2><p>Получено <strong>+${reward.earnedXp} XP</strong>${reward.levelUp?` · Новый уровень ${reward.level}!`:""}${levelMessage}</p><button class="primary-button" data-practice-back type="button">К упражнениям</button></section>`;
    callbacks.refreshXp();
  }

  function handleClick(event, container, callbacks) {
    const card=event.target.closest("[data-practice]");
    if(card){stop();run=newRun(card.dataset.practice);run.container=container;run.callbacks=callbacks;container.innerHTML=view();return true;}
    if(event.target.closest("[data-practice-back]")){stop();container.innerHTML=overview();return true;}
    if(!run)return false;
    if(event.target.closest("[data-practice-demo]")){playReference();return true;}
    if(event.target.closest("[data-practice-enable]")){enableMic(container);return true;}
    if(event.target.closest("[data-practice-record]")){
      const activeRun=run;
      run.captureStart=performance.now();run.hits=[];run.lastHit=0;run.captureRhythm=true;
      container.querySelector("[data-practice-feedback]").textContent="Повторяй рисунок сейчас — запись закончится автоматически.";
      setTimeout(()=>{if(run!==activeRun||!run.captureRhythm)return;run.captureRhythm=false;const expectedTimes=run.rhythmPattern.flatMap((hit,i)=>hit?[i*320]:[]);const used=new Set();let matched=0;for(const target of expectedTimes){let best=-1,bestDistance=220;run.hits.forEach((hit,i)=>{const distance=Math.abs(hit-target);if(!used.has(i)&&distance<bestDistance){best=i;bestDistance=distance;}});if(best>=0){used.add(best);matched++;}}finish(container,callbacks,matched,expectedTimes.length,"Ритмический рисунок");},3200);
      return true;
    }
    return false;
  }

  window.VQ2Practice={overview,handleClick,stop};
})();
