(() => {
  const find = selector => document.querySelector(selector);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  let owner, week, selectedDate, selectedVisit;
  let generation = 0;

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function addDays(date, days) {
    return new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  }
  function localParts(instant) {
    const format = new Intl.DateTimeFormat('en-CA', { timeZone: owner.profile.timezone,
      year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
    const parts = {};
    for (const part of format.formatToParts(new Date(instant))) parts[part.type] = part.value;
    return { date: parts.year + '-' + parts.month + '-' + parts.day, minute: Number(parts.hour)*60 + Number(parts.minute) };
  }
  function clock(minute) {
    const hour = Math.floor(minute/60);
    return (hour % 12 || 12) + ':' + String(minute % 60).padStart(2,'0') + (hour % 24 < 12 ? ' AM' : ' PM');
  }
  function minutes(value) { const [h,m] = value.split(':').map(Number); return h*60+m; }
  function dateLabel(date, options) {
    return new Intl.DateTimeFormat('en-CA', {timeZone:'UTC', ...options}).format(new Date(date+'T12:00:00Z'));
  }
  function say(text, error=false) {
    const message=find('#calendar-message'); message.textContent=text; message.hidden=!text; message.classList.toggle('error',error);
  }
  async function request(path, method='GET') {
    const response=await fetch(path,{method});
    const body=await response.json();
    if (!response.ok) throw new Error(body.error || 'Could not load your schedule.');
    return body;
  }
  function showVisit(visit) {
    selectedVisit=visit;
    find('#visit-title').textContent=visit.serviceName;
    const start=localParts(visit.start), end=localParts(visit.end);
    const fields=[
      ['When', dateLabel(start.date,{weekday:'short',month:'short',day:'numeric'})+' · '+clock(start.minute)+'–'+clock(end.minute)],
      ['Client', visit.guestName], ['Email',visit.guestEmail], ['Phone',visit.guestPhone],
      ['Price', new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(visit.priceCents/100)+' CAD · Pay in person'],
      ['Reference',visit.id.toUpperCase()], ['Status',visit.status]
    ];
    if (visit.notes) fields.push(['Notes', visit.notes]);
    const info=find('#visit-info'); info.replaceChildren();
    for (const [label,value] of fields) {
      const line=element('p',''); line.append(element('strong','',label+': '),document.createTextNode(value)); info.append(line);
    }
    find('#cancel-visit').hidden=visit.status!=='confirmed' || Date.parse(visit.start)<=Date.now(); 
    find('#visit-dialog').showModal();
  }
  find('#cancel-visit').addEventListener('click',async () => {
    const visit=selectedVisit;
    if (!visit || !window.confirm('Cancel this appointment and release the slot? You will need to notify the client.')) return;
    const button=find('#cancel-visit'); button.disabled=true;
    try {
      await request('/api/appointments/'+visit.id+'/cancel','POST');
      find('#visit-dialog').close(); await refresh();
    } catch (error) { find('#visit-dialog').close(); say(error.message,true); }
    finally { button.disabled=false; }
  });

  function render(appointments) {
    const booked=appointments.filter(visit=>visit.status==='confirmed');
    const cancelled=appointments.filter(visit=>visit.status==='cancelled');
    const today=localParts(Date.now()).date;
    const starts=[], ends=[];
    for (const day of days) {
      for (const shift of owner.hours[day.toLowerCase()]) { starts.push(minutes(shift.start)); ends.push(minutes(shift.end)); }
    }
    for (const visit of booked) { starts.push(localParts(visit.start).minute); ends.push(localParts(visit.end).minute); }
    // Include both working hours and booked visits: a later change to working hours must not hide a booking.
    const first=starts.length ? Math.floor(Math.min(...starts)/60)*60 : 540;
    const last=ends.length ? Math.ceil(Math.max(...ends)/60)*60 : 1020;
    const scale=1; // One minute = one pixel; a 45-minute visit is 45 pixels tall.
    const grid=element('div','week-table');
    const axis=element('div','time-axis'); axis.append(element('div','day-label','Time'));
    const labels=element('div','time-labels'); labels.style.height=(last-first)*scale+'px';
    for (let m=first;m<last;m+=60) { const label=element('span','hour-label',clock(m)); label.style.top=(m-first)*scale+'px';labels.append(label); }
    axis.append(labels);grid.append(axis);
    for(let i=0;i<7;i++) {
      const date=addDays(week,i), column=element('div','day-column');
      const header=element('div','day-label'+(date===today?' is-today':''),dateLabel(date,{weekday:'short',day:'numeric',month:'short'}));
      const lane=element('div','day-lane'); lane.style.height=(last-first)*scale+'px';
      for (const shift of owner.hours[days[i].toLowerCase()]) {
        const band=element('div','open-shift'); band.style.top=(minutes(shift.start)-first)*scale+'px';
        band.style.height=(minutes(shift.end)-minutes(shift.start))*scale+'px';lane.append(band);
      }
      for (const visit of booked) {
        const start=localParts(visit.start); if(start.date!==date) continue;
        const button=element('button','visit-block');button.type='button';
        // Measure from the first displayed hour: 10:15 is 75 minutes below a 9:00 start.
        button.style.top=(start.minute-first)*scale+'px';button.style.height=visit.duration*scale+'px';
        const description=clock(start.minute)+' · '+visit.serviceName+' · '+visit.guestName;
        button.title=description;button.setAttribute('aria-label',days[i]+' '+description);
        button.append(element('strong','',visit.serviceName),element('span','',clock(start.minute)+' · '+visit.guestName));
        button.addEventListener('click',()=>showVisit(visit));lane.append(button);
      }
      column.append(header,lane);grid.append(column);
    }
    find('#owner-timetable').replaceChildren(grid);
    find('#calendar-count').textContent=booked.length===0?'No appointments this week':booked.length+' appointment'+(booked.length===1?'':'s');
    const list=find('#cancelled-list ul');list.replaceChildren();find('#cancelled-list').hidden=!cancelled.length;
    for(const visit of cancelled) {
      const item=element('li',''), start=localParts(visit.start);
      const button=element('button','cancelled-entry',dateLabel(start.date,{weekday:'short'})+' '+clock(start.minute)+' · '+visit.serviceName+' · '+visit.guestName);
      button.type='button';button.addEventListener('click',()=>showVisit(visit));item.append(button);list.append(item);
    }
  }

  async function refresh() {
    if(!owner) return;
    // If the owner switches weeks before this request finishes, only the latest response should be drawn.
    const mine=++generation; find('#calendar-refresh').disabled=true;
    try { const data=await request('/api/appointments?date='+week); if(mine===generation){render(data.appointments);say('');} }
    catch(error){if(mine===generation){find('#owner-timetable').replaceChildren();find('#cancelled-list').hidden=true;find('#calendar-count').textContent='';say(error.message,true);}}
    finally {if(mine===generation)find('#calendar-refresh').disabled=false;}
  }
  function choose(date) {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return;
    const day=new Date(date+'T12:00:00Z').getUTCDay(); selectedDate=date;
    week=addDays(date,-((day+6)%7));find('#calendar-date').value=week;refresh();
  }
  find('#calendar-date').addEventListener('change',()=>choose(find('#calendar-date').value));
  find('#calendar-prev').addEventListener('click',()=>choose(addDays(week,-7)));
  find('#calendar-next').addEventListener('click',()=>choose(addDays(week,7)));
  find('#calendar-today').addEventListener('click',()=>choose(localParts(Date.now()).date));
  find('#calendar-refresh').addEventListener('click',refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && owner)refresh();});
  window.bookboothCalendar={
    load(data){
      const same=owner && owner.bookingSlug===data.bookingSlug; owner=data;
      find('#calendar-zone').textContent=owner.profile.timezone.replaceAll('_',' ');
      const url=new URL('/book?business='+owner.bookingSlug,location.origin);
      find('#public-booking-link').value=url.href;find('#open-booking-page').href=url.href;
      find('#publishing-status').textContent=owner.bookingEnabled?'Bookings on · Local link':'Bookings off';
      choose(same && selectedDate ? selectedDate : localParts(Date.now()).date);
    },
    clear(){generation++;owner=null;selectedDate=null;selectedVisit=null;find('#owner-timetable').replaceChildren();find('#cancelled-list ul').replaceChildren();find('#cancelled-list').hidden=true;find('#visit-info').replaceChildren();if(find('#visit-dialog').open)find('#visit-dialog').close();find('.workspace-settings').open=false;}
  };
})();
