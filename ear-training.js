(function () {
  const noteNames = ["До", "До♯ / Ре♭", "Ре", "Ре♯ / Ми♭", "Ми", "Фа", "Фа♯ / Соль♭", "Соль", "Соль♯ / Ля♭", "Ля", "Ля♯ / Си♭", "Си"];
  const shortNotes = ["До", "Ре", "Ми", "Фа", "Соль", "Ля", "Си"];
  const intervalSet = [{n:"малая секунда",s:1},{n:"большая секунда",s:2},{n:"малая терция",s:3},{n:"большая терция",s:4},{n:"чистая кварта",s:5},{n:"чистая квинта",s:7}];
  const modes = [
    {id:"pitch",title:"Различие высоты звука",desc:"Сравни две ноты и определи, какая звучит выше.",game:"Сравнение двух звуков",difficulty:1},
    {id:"interval",title:"Интервальный слух",desc:"Узнавай расстояние между двумя последовательно звучащими нотами.",game:"Узнай интервал",difficulty:3},
    {id:"tonality",title:"Чувство тональности",desc:"Слушай гамму и находи ноту, которая ощущается её центром.",game:"Найди тонику",difficulty:4},
    {id:"harmony",title:"Гармонический слух",desc:"Различай характер трезвучий по одновременному звучанию нот.",game:"Узнай аккорд",difficulty:4},
    {id:"melody",title:"Мелодический слух",desc:"Запоминай направление короткой мелодии и её повороты.",game:"Повтори контур",difficulty:5},
    {id:"rhythm",title:"Ритмический слух",desc:"Слушай ритмический рисунок и находи его запись.",game:"Сравни ритм",difficulty:4},
    {id:"absolute",title:"Абсолютный слух",desc:"Тренируй распознавание отдельной ноты без сравнения с другой.",game:"Назови ноту",difficulty:5},
  ];
  let session = null;
  let audioContext;
  const choose = (items) => items[Math.floor(Math.random() * items.length)];
  const shuffle = (items) => [...items].sort(() => Math.random() - 0.5);
  const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const noteIndex = (midi) => ((midi % 12) + 12) % 12;
  const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));

  function createChallenge(id) {
    if (id === "pitch") {
      const a = 55 + Math.floor(Math.random() * 14);
      const delta = choose([-3,-2,-1,1,2,3]);
      const b = a + delta;
      return {audio:[a,b], options:["Первый выше","Второй выше"], answer:delta < 0 ? 0 : 1, prompt:"Какая нота звучит выше?"};
    }
    if (id === "interval") {
      const it = choose(intervalSet); const root = 55 + Math.floor(Math.random() * 12);
      const opts = shuffle(intervalSet.slice(0,5).map(x=>x.n)); opts.push("чистая квинта");
      return {audio:[root,root+it.s], options:opts, answer:opts.indexOf(it.n), prompt:"Какой интервал прозвучал вверх?"};
    }
    if (id === "tonality") {
      const root = 48 + Math.floor(Math.random() * 12);
      const scale = [0,2,4,5,7,9,11,12];
      const opts = shuffle([root,root+4,root+7]);
      return {audio:scale.map(n=>root+n), options:opts.map(n=>noteNames[noteIndex(n)]), answer:opts.indexOf(root), prompt:"Какая нота была тоникой — центром гаммы?"};
    }
    if (id === "harmony") {
      const root = 48 + Math.floor(Math.random() * 12), quality = choose([{n:"Мажорное",a:4,b:7},{n:"Минорное",a:3,b:7},{n:"Уменьшённое",a:3,b:6}]);
      const options = ["Мажорное","Минорное","Уменьшённое"];
      return {audio:[root,root+quality.a,root+quality.b], options, answer:options.indexOf(quality.n), prompt:"Какого типа прозвучало трезвучие?",chord:true};
    }
    if (id === "melody") {
      const contours = [
        {n:"Поднимается",d:[0,2,4,6]}, {n:"Опускается",d:[6,4,2,0]},
        {n:"Сначала вверх, затем вниз",d:[0,4,6,2]}, {n:"Сначала вниз, затем вверх",d:[6,2,0,4]},
      ]; const item=choose(contours), root=60;
      return {audio:item.d.map(n=>root+n), options:contours.map(x=>x.n), answer:contours.indexOf(item), prompt:"Как двигалась мелодия?"};
    }
    if (id === "rhythm") {
      const patterns = [[1,0,1,0,1,0,1,0],[1,0,0,1,1,0,0,1],[1,1,0,0,1,0,1,0],[1,0,1,1,0,1,0,0]];
      const pattern=choose(patterns), options=shuffle(patterns);
      return {audio:pattern, options:options.map(p=>p.map(v=>v?"●":"·").join(" ")), answer:options.indexOf(pattern), prompt:"Какой рисунок совпадает с услышанным?",rhythm:true};
    }
    const optionsPool=[0,2,4,5,7,9,11], midi=60+choose(optionsPool), answer=noteIndex(midi), options=shuffle(optionsPool);
    return {audio:[midi], options:options.map(n=>shortNotes[[0,2,4,5,7,9,11].indexOf(n)]), answer:options.indexOf(answer), prompt:"Как называется эта нота?"};
  }

  async function play(challenge) {
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx) return;
    audioContext ||= new Ctx();
    if(audioContext.state === "suspended") await audioContext.resume();
    const tone=(midi,when,duration=.38,wave="sine")=>{
      const osc=audioContext.createOscillator(), gain=audioContext.createGain();
      osc.type=wave; osc.frequency.value=typeof midi==="number"&&midi>0?freq(midi):880;
      gain.gain.setValueAtTime(.0001,when); gain.gain.exponentialRampToValueAtTime(.22,when+.025); gain.gain.exponentialRampToValueAtTime(.0001,when+duration);
      osc.connect(gain).connect(audioContext.destination); osc.start(when); osc.stop(when+duration+.02);
    };
    const now=audioContext.currentTime+.08;
    if(challenge.rhythm){challenge.audio.forEach((hit,i)=>{if(hit)tone(0,now+i*.28,.11,"triangle");});return;}
    if(challenge.chord){challenge.audio.forEach(n=>tone(n,now,.9));return;}
    challenge.audio.forEach((n,i)=>tone(n,now+i*(challenge.audio.length>4?.32:.65),.34));
  }

  function overview() {
    return `<section class="ear-overview"><p class="theory-intro">Выбери навык для тренировки. В каждой игре пять звуковых заданий; после раунда появятся результат и XP.</p><button class="ear-endless-card" data-ear-endless="true" type="button"><span class="eyebrow">Бесконечный режим</span><strong>Выше или ниже?</strong><span>Слушай две ноты подряд: за правильный ответ переходи дальше. Интервал сужается, диапазон высот расширяется.</span></button><div class="ear-grid">${modes.map(m=>`<button class="ear-card" data-ear-category="${m.id}" type="button"><span class="eyebrow">Тренажёр</span><h2>${esc(m.title)}</h2><p>${esc(m.desc)}</p><b>${esc(m.game)} →</b></button>`).join("")}</div></section>`;
  }

  function endlessQuestion(level) {
    const gap=Math.max(1,7-Math.floor((level-1)/3));
    const radius=Math.min(22,7+Math.floor((level-1)/3)*2);
    const low=60-radius, high=60+radius-gap;
    const first=low+Math.floor(Math.random()*(high-low+1));
    const delta=Math.random()<.5?-gap:gap;
    return {audio:[first,first+delta],answer:delta>0?0:1};
  }

  function endlessHtml() {
    const q=session.question;
    return `<section class="ear-game ear-endless-game"><button class="back-button" data-ear-stop type="button">Остановить забег</button><header class="lesson-header"><span class="eyebrow">Бесконечный режим · уровень ${session.level}</span><h2>Выше или ниже?</h2><p>Слушай две ноты подряд и выбери, куда сдвинулась вторая. Верный ответ ведёт на следующий уровень.</p></header><div class="ear-play-panel"><button class="primary-button ear-play" data-ear-play-endless type="button">▶ Слушать пару</button></div><div class="ear-answer-grid"><button class="ear-answer" data-ear-answer-endless="0" type="button">Вторая выше</button><button class="ear-answer" data-ear-answer-endless="1" type="button">Вторая ниже</button></div><div class="ear-feedback" data-ear-endless-feedback></div><button class="primary-button ear-next" data-ear-endless-next type="button" hidden>Следующий уровень →</button></section>`;
  }

  function finishEndless(container, callbacks, reason) {
    const score=session.score;
    const reward=score>0?callbacks.award({activityId:"ear-pitch-endless",label:"Слух · Выше или ниже?",difficulty:Math.min(20,score),correct:score,total:score}):null;
    session=null;
    container.innerHTML=`<section class="ear-result"><span class="eyebrow">Забег завершён</span><h2>Пройдено уровней: ${score}</h2><p>${esc(reason)}${reward?` Получено <strong>+${reward.earnedXp} XP</strong>${reward.levelUp?` · Новый уровень ${reward.level}!`:""}`:" Ответь правильно хотя бы один раз, чтобы получить XP."}</p><button class="primary-button" data-ear-back type="button">К направлениям слуха</button></section>`;
    if(reward)callbacks.refreshXp();
  }

  function questionHtml() {
    const m=modes.find(x=>x.id===session.id), q=session.questions[session.index];
    return `<section class="ear-game"><button class="back-button" data-ear-back type="button">← Все направления</button><header class="lesson-header"><span class="eyebrow">${esc(m.title)} · Задание ${session.index+1} из 5</span><h2>${esc(m.game)}</h2><p>${esc(q.prompt)} Нажми «Слушать» столько раз, сколько нужно.</p></header><div class="ear-play-panel"><button class="primary-button ear-play" data-ear-play type="button">▶ Слушать</button></div><div class="ear-answer-grid">${q.options.map((x,i)=>`<button class="ear-answer" data-ear-answer="${i}" type="button">${q.rhythm?`<span class="rhythm-pattern">${esc(x)}</span>`:esc(x)}</button>`).join("")}</div><div class="ear-feedback" data-ear-feedback></div><button class="primary-button ear-next" data-ear-next type="button" hidden>${session.index===4?"Завершить раунд":"Следующее задание →"}</button></section>`;
  }

  function start(id, container) {
    session={id,index:0,score:0,questions:Array.from({length:5},()=>createChallenge(id))};
    container.innerHTML=questionHtml();
    play(session.questions[0]);
  }

  function handleClick(event, container, callbacks) {
    if(event.target.closest("[data-ear-endless]")){session={id:"pitch-endless",endless:true,level:1,score:0,question:null,answered:false};session.question=endlessQuestion(session.level);container.innerHTML=endlessHtml();play(session.question);return true;}
    const category=event.target.closest("[data-ear-category]");
    if(category){start(category.dataset.earCategory,container);return true;}
    if(event.target.closest("[data-ear-back]")){session=null;container.innerHTML=overview();return true;}
    if(!session)return false;
    if(session.endless){
      if(event.target.closest("[data-ear-stop]")){finishEndless(container,callbacks,"Ты остановил забег.");return true;}
      if(event.target.closest("[data-ear-play-endless]")){play(session.question);return true;}
      const endlessAnswer=event.target.closest("[data-ear-answer-endless]");
      if(endlessAnswer&&!session.answered){
        session.answered=true;
        const selected=Number(endlessAnswer.dataset.earAnswerEndless), correct=selected===session.question.answer;
        container.querySelectorAll("[data-ear-answer-endless]").forEach((b,i)=>{b.disabled=true;if(i===session.question.answer)b.classList.add("is-correct");else if(i===selected)b.classList.add("is-incorrect");});
        if(correct){session.score++;session.level++;container.querySelector("[data-ear-endless-feedback]").textContent=`Верно! Текущая серия: ${session.score}.`;container.querySelector("[data-ear-endless-next]").hidden=false;}
        else finishEndless(container,callbacks,`Ошибка на уровне ${session.level}.`);
        return true;
      }
      if(event.target.closest("[data-ear-endless-next]")){session.question=endlessQuestion(session.level);session.answered=false;container.innerHTML=endlessHtml();play(session.question);return true;}
      return false;
    }
    if(event.target.closest("[data-ear-play]")){play(session.questions[session.index]);return true;}
    const answerButton=event.target.closest("[data-ear-answer]");
    if(answerButton){
      if(session.answered)return true;
      session.answered=true;
      const q=session.questions[session.index], selected=Number(answerButton.dataset.earAnswer), right=selected===q.answer;
      if(right)session.score++;
      container.querySelectorAll("[data-ear-answer]").forEach((b,i)=>{b.disabled=true;if(i===q.answer)b.classList.add("is-correct");else if(i===selected)b.classList.add("is-incorrect");});
      container.querySelector("[data-ear-feedback]").textContent=right?"Верно!":"Пока не совпало. Правильный ответ: "+q.options[q.answer];
      container.querySelector("[data-ear-next]").hidden=false;
      return true;
    }
    if(event.target.closest("[data-ear-next]")){
      if(session.index<4){session.index++;session.answered=false;container.innerHTML=questionHtml();play(session.questions[session.index]);}
      else {const m=modes.find(x=>x.id===session.id), score=session.score; const reward=callbacks.award({activityId:`ear-${session.id}`,label:`Слух · ${m.title}`,difficulty:m.difficulty,correct:score,total:5});session=null;container.innerHTML=`<section class="ear-result"><span class="eyebrow">Раунд завершён</span><h2>Результат: ${score} из 5</h2><p>Получено <strong>+${reward.earnedXp} XP</strong>${reward.levelUp?` · Новый уровень ${reward.level}!`:""}</p><button class="primary-button" data-ear-back type="button">К направлениям слуха</button></section>`;callbacks.refreshXp();}
      return true;
    }
    return false;
  }

  window.VQ2Ear={overview,handleClick};
})();
