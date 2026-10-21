'use strict';
const bq=s=>document.querySelector(s), money=n=>new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(n/100);
let business=null, selectedSlot=null, slotsGeneration=0, requestKey=crypto.randomUUID(), submitting=false, lastAttempt='';
const businessSlug=new URLSearchParams(location.search).get('business');
function be(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function notice(text,error=false){const n=bq('#booking-message');n.textContent=text;n.hidden=!text;n.classList.toggle('error',error);if(error){n.focus();n.scrollIntoView({block:'start'});}}
async function bookingApi(url,method='GET',body){let res;try{res=await fetch(url,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});}catch{throw new Error('Connection lost. Your booking may have been received. Retry without changing your details to safely check it.');}const data=await res.json();if(!res.ok){const error=new Error(data.error||'Please try again.');error.status=res.status;throw error;}return data;}
function service(){return business?.services.find(s=>s.id===bq('#booking-service').value);}
function timeLabel(start){return new Intl.DateTimeFormat('en-CA',{timeZone:business.timezone,hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(start));}
function visitLabel(start){return new Intl.DateTimeFormat('en-CA',{timeZone:business.timezone,weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(start));}
function review(){const s=service();bq('#booking-review').textContent=s&&selectedSlot?`${s.name} · ${s.duration} min · ${money(s.priceCents)} CAD — ${visitLabel(selectedSlot.start)}`:'Choose a service and an available time.';bq('#confirm-booking').disabled=!s||!selectedSlot||submitting;}
async function loadSlots(){
  const generation=++slotsGeneration;selectedSlot=null;review();const grid=bq('#available-slots');grid.replaceChildren();const s=service(),date=bq('#booking-date').value;
  if(!s||!date){bq('#slot-help').textContent='Choose a service and date to see available times.';return;}
  bq('#service-description').textContent=`${s.duration} minutes · ${money(s.priceCents)} CAD · Pay in person`;
  bq('#slot-help').textContent='Checking availability…';
  try{
    const data=await bookingApi(`/api/public/businesses/${business.slug}/slots?service=${encodeURIComponent(s.id)}&date=${encodeURIComponent(date)}`);if(generation!==slotsGeneration)return;
    bq('#slot-help').textContent=data.slots.length?`All times are in ${business.timezone.replaceAll('_',' ')}. Slots are confirmed when you finish booking.`:'No times are available for this service on this day. Try another date or service.';
    for(const slot of data.slots){const label=be('label','slot-choice'),input=document.createElement('input');input.type='radio';input.name='slot';input.value=slot.start;input.required=true;input.addEventListener('change',()=>{selectedSlot=slot;review();});label.append(input,be('span','',timeLabel(slot.start)));grid.append(label);}
  }catch(error){if(generation===slotsGeneration)bq('#slot-help').textContent=error.message;}
}
function displayBusiness(data){
  business=data;bq('#booking-loading').hidden=true;bq('#booking-workspace').hidden=false;bq('#page-title').textContent='Your next good moment.';bq('#page-intro').textContent='A service you love. A time that fits. No account needed.';
  bq('#business-monogram').textContent=data.businessName.slice(0,2).toUpperCase();bq('#business-name').textContent=data.businessName;bq('#business-category').textContent=data.category;bq('#business-bio').textContent=data.bio;bq('#business-address').textContent=data.address;bq('#business-phone').textContent=data.phone?`Contact: ${data.phone}`:'';bq('#business-zone').textContent=`Business time zone: ${data.timezone.replaceAll('_',' ')}`;
  const select=bq('#booking-service');select.replaceChildren();for(const s of data.services){const option=be('option','',`${s.name} — ${s.duration} min — ${money(s.priceCents)} CAD`);option.value=s.id;select.append(option);}
  bq('#booking-date').min=data.today;bq('#booking-date').max=data.lastDate;bq('#booking-date').value=data.today;
  if(!data.services.length){notice('This business has no bookable services yet.');}loadSlots();
}
bq('#booking-service').addEventListener('change',loadSlots);bq('#booking-date').addEventListener('change',loadSlots);
bq('#guest-booking-form').addEventListener('submit',async event=>{
  event.preventDefault();if(submitting||!selectedSlot||!service())return;notice('');
  const s=service(),values=Object.fromEntries(new FormData(event.currentTarget));
  const payload={serviceId:s.id,serviceVersion:s.version,start:selectedSlot.start,guestName:values.guestName,guestEmail:values.guestEmail,guestPhone:values.guestPhone,notes:values.notes};
  const attempt=JSON.stringify(payload);if(lastAttempt&&lastAttempt!==attempt)requestKey=crypto.randomUUID();lastAttempt=attempt;payload.requestKey=requestKey;
  submitting=true;const controls=[...event.currentTarget.querySelectorAll('input,select,textarea,button')];controls.forEach(n=>n.disabled=true);bq('#confirm-booking').textContent='Confirming your booking…';
  try{
    const booked=await bookingApi(`/api/public/businesses/${business.slug}/bookings`,'POST',payload);
    bq('#guest-booking-form').hidden=true;bq('#booking-confirmation').hidden=false;const details=bq('#confirmation-details');details.replaceChildren();
    for(const [name,value] of [['Business',business.businessName],['Service',`${booked.serviceName} · ${booked.duration} minutes`],['When',visitLabel(booked.start)],['For',booked.guestName],['Total',`${money(booked.priceCents)} CAD · Pay in person`],['Booking reference',booked.id.toUpperCase()]]){const p=be('p');p.append(be('strong','',`${name}: `),document.createTextNode(value));details.append(p);}
    bq('#booking-confirmation').focus();bq('#booking-confirmation').scrollIntoView({block:'start'});
  }catch(error){notice(error.message,true);if(error.status===409){await loadSlots();}}
  finally{submitting=false;controls.forEach(n=>n.disabled=false);bq('#confirm-booking').textContent='Confirm booking ↗';review();}
});
bq('#book-another').addEventListener('click',()=>{bq('#booking-confirmation').hidden=true;bq('#guest-booking-form').hidden=false;bq('#guest-booking-form').reset();requestKey=crypto.randomUUID();lastAttempt='';bq('#booking-date').value=business.today;loadSlots();bq('#booking-service').focus();});
(async()=>{try{
  if(businessSlug){displayBusiness(await bookingApi(`/api/public/businesses/${encodeURIComponent(businessSlug)}`));return;}
  const businesses=await bookingApi('/api/public/businesses'),directory=bq('#business-directory');directory.hidden=false;
  if(!businesses.length){directory.append(be('p','empty-state','No businesses are accepting bookings yet. Business owners can enable guest bookings from their workspace.'));return;}
  for(const item of businesses){const card=be('article','panel directory-card');card.append(be('p','eyebrow',item.category),be('h2','',item.businessName),be('p','',item.bio||'Find your next appointment.'),be('p','muted',item.address||item.timezone.replaceAll('_',' ')));const link=be('a','button','View services & times ↗');link.href=`/book?business=${encodeURIComponent(item.slug)}`;card.append(link);directory.append(card);}
}catch(error){notice(error.message,true);}finally{bq('#booking-loading').hidden=true;}})();
