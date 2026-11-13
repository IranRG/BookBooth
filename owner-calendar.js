(() => {
    const q = s => document.querySelector(s), make = (tag, cls, text) => {
        const n = document.createElement(tag);
        if (cls)
            n.className = cls;
        if (text !== undefined)
            n.textContent = text;
        return n;
    };
    let owner = null, selected = '', week = '', appointments = [], generation = 0;
    const add = (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
    const dateInZone = stamp => {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
            timeZone: owner.profile.timezone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).formatToParts(new Date(stamp)).map(p => [p.type, p.value]));
        return `${p.year}-${p.month}-${p.day}`;
    };
    const dayText = date => new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric'
    }).format(new Date(`${date}T12:00:00Z`));
    const time = stamp => new Intl.DateTimeFormat('en-CA', { timeZone: owner.profile.timezone, hour: 'numeric', minute: '2-digit' }).format(new Date(stamp));
    const money = cents => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100);
    function startOfWeek(date) {
        const day = new Date(`${date}T12:00:00Z`).getUTCDay();
        return add(date, -((day + 6) % 7));
    }
    function say(text, error = false) {
        q('#calendar-message').textContent = text;
        q('#calendar-message').hidden = !text;
        q('#calendar-message').classList.toggle('error', error);
    }
    async function request(url, method = 'GET') {
        const res = await fetch(url, { method });
        const data = await res.json();
        if (!res.ok)
            throw new Error(data.error || 'Could not load your schedule.');
        return data;
    }
    function render() {
        const strip = q('#owner-week');
        strip.replaceChildren();
        for (let i = 0; i < 7; i++) {
            const date = add(week, i), count = appointments.filter(a => a.status === 'confirmed' && dateInZone(a.start) === date).length;
            const button = make('button', date === selected ? 'week-day active' : 'week-day');
            button.type = 'button';
            button.setAttribute('aria-pressed', String(date === selected));
            button.setAttribute('aria-label', `${dayText(date)}, ${count} appointments`);
            button.append(make('span', '', new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))), make('strong', '', date.slice(-2)), make('small', '', `${count} booked`));
            button.addEventListener('click', () => {
                selected = date;
                q('#calendar-date').value = date;
                render();
            });
            strip.append(button);
        }
        const total = appointments.filter(a => a.status === 'confirmed').length;
        q('#calendar-count').textContent = `${total} appointment${total === 1 ? '' : 's'} this week`;
        q('#selected-day-title').textContent = dayText(selected);
        const day = new Intl.DateTimeFormat('en', { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${selected}T12:00:00Z`)).toLowerCase();
        q('#day-working-hours').textContent = owner.hours[day].length ? `Working hours: ${owner.hours[day].map(p => `${p.start}–${p.end}`).join(' / ')}` : 'Day off · Existing appointments still appear below.';
        const list = q('#owner-appointments');
        list.replaceChildren();
        const daily = appointments.filter(a => dateInZone(a.start) === selected);
        if (!daily.length) {
            list.append(make('p', 'empty-state', 'A little breathing room. No appointments booked for this day.'));
            return;
        }
        daily.forEach((a, i) => {
            const row = make('article', 'owner-appointment-row'), stamp = make('time', 'appointment-clock', time(a.start));
            stamp.dateTime = a.start;
            const card = make('div', `owner-appointment-card ${a.status === 'cancelled' ? 'cancelled' : ['sage', 'sand', 'lavender'][i % 3]}`), heading = make('div', 'appointment-card-heading');
            heading.append(make('h4', '', a.serviceName), make('span', '', a.status === 'cancelled' ? 'Cancelled' : 'Confirmed'));
            card.append(heading, make('p', 'appointment-person', a.guestName), make('p', 'appointment-meta', `${time(a.start)}–${time(a.end)} · ${a.duration} min · ${money(a.priceCents)} CAD · Pay in person`));
            const details = make('details', 'client-details');
            details.append(make('summary', '', 'Client details & booking reference'));
            for (const [label, value] of [['Email', a.guestEmail], ['Phone', a.guestPhone], ['Notes', a.notes || 'No additional notes'], ['Reference', a.id.toUpperCase()]]) {
                const p = make('p');
                p.append(make('strong', '', `${label}: `), document.createTextNode(value));
                details.append(p);
            }
            card.append(details);
            if (a.status === 'confirmed' && Date.parse(a.start) > Date.now()) {
                const cancel = make('button', 'cancel-appointment', 'Cancel appointment');
                cancel.type = 'button';
                cancel.addEventListener('click', async () => {
                    if (!window.confirm(`Cancel ${a.guestName}'s ${a.serviceName} appointment? This frees the time slot. You will need to notify the client yourself.`))
                        return;
                    cancel.disabled = true;
                    try {
                        await request(`/api/appointments/${a.id}/cancel`, 'POST');
                        await refresh();
                        say('Appointment cancelled. The time slot is available again. Please contact the client.');
                    }
                    catch (error) {
                        say(error.message, true);
                        cancel.disabled = false;
                    }
                });
                card.append(cancel);
            }
            row.append(stamp, card);
            list.append(row);
        });
    }
    async function refresh() {
        if (!owner)
            return;
        const mine = ++generation;
        say('Loading your appointments…');
        q('#calendar-refresh').disabled = true;
        try {
            const data = await request(`/api/appointments?date=${week}`);
            if (mine !== generation)
                return;
            appointments = data.appointments;
            render();
            say('');
        }
        catch (error) {
            if (mine === generation) {
                q('#owner-appointments').replaceChildren();
                say(error.message, true);
            }
        }
        finally {
            if (mine === generation)
                q('#calendar-refresh').disabled = false;
        }
    }
    function choose(date) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date))
            return;
        selected = date;
        week = startOfWeek(date);
        q('#calendar-date').value = date;
        refresh();
    }
    q('#calendar-date').addEventListener('change', () => choose(q('#calendar-date').value));
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && owner)
            refresh();
    });
    q('#calendar-prev').addEventListener('click', () => choose(add(selected, -7)));
    q('#calendar-next').addEventListener('click', () => choose(add(selected, 7)));
    q('#calendar-today').addEventListener('click', () => choose(dateInZone(Date.now())));
    q('#calendar-refresh').addEventListener('click', refresh);
    window.bookboothCalendar = {
        load(data) {
            const same = owner?.bookingSlug === data.bookingSlug;
            owner = data;
            q('#calendar-zone').textContent = `All times in ${owner.profile.timezone.replaceAll('_', ' ')} · Payments in person`;
            const url = new URL(`/book?business=${owner.bookingSlug}`, location.origin);
            q('#public-booking-link').value = url.href;
            q('#open-booking-page').href = url.href;
            q('#publishing-status').textContent = owner.bookingEnabled ? 'Guest bookings are enabled. This local link works on this computer; public sharing needs hosting.' : 'Guest bookings are off. Add a service, enable the checkbox above, and save to open your booking page.';
            choose(same && selected ? selected : dateInZone(Date.now()));
        }, clear() {
            generation++;
            owner = null;
            appointments = [];
            selected = '';
            week = '';
            q('#owner-appointments').replaceChildren();
            q('#owner-week').replaceChildren();
        }
    };
})();
