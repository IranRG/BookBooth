'use strict';
const $ = selector => document.querySelector(selector);
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
let user = null, dirty = false, saving = false, sequence = 0;
const title = text => text[0].toUpperCase() + text.slice(1);
function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls)
        node.className = cls;
    if (text !== undefined)
        node.textContent = text;
    return node;
}
function message(text, error = false) {
    const box = $('#message');
    box.textContent = text;
    box.hidden = !text;
    box.classList.toggle('error', error);
    if (error) {
        box.focus();
        box.scrollIntoView({ block: 'start' });
    }
}
function authMode(mode) {
    const login = mode === 'login';
    $('#register-form').hidden = login;
    $('#login-form').hidden = !login;
    $('#show-register').setAttribute('aria-pressed', String(!login));
    $('#show-login').setAttribute('aria-pressed', String(login));
    $('#auth-heading').textContent = login ? 'Welcome back.' : 'Let’s make it yours.';
}
function showAuth(mode) {
    user = null;
    dirty = false;
    window.bookboothCalendar.clear();
    $('#auth').hidden = false;
    $('#dashboard').hidden = true;
    $('#logout').hidden = true;
    authMode(mode);
}
async function api(url, method = 'GET', body) {
    let response;
    try {
        response = await fetch(url, {
            method,
            credentials: 'same-origin',
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined
        });
    }
    catch {
        throw new Error('Cannot reach BookBooth. Check that the local server is running.');
    }
    let data;
    try {
        data = await response.json();
    }
    catch {
        throw new Error('Open BookBooth through http://localhost:3000.');
    }
    if (!response.ok) {
        const error = new Error(data.error || 'Please try again.');
        error.status = response.status;
        throw error;
    }
    return data;
}
// Remember unsaved edits so leaving the page does not silently discard them.
function markDirty() {
    dirty = true;
    $('#save-status').textContent = 'You have unsaved changes.';
    summary();
}
function timezones(selected) {
    const zones = new Set(['America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Halifax', 'America/St_Johns', 'UTC', selected]);
    if (Intl.supportedValuesOf)
        for (const zone of Intl.supportedValuesOf('timeZone'))
            zones.add(zone);
    const select = $('#business-timezone');
    select.replaceChildren();
    for (const zone of [...zones].sort()) {
        const option = el('option', '', zone.replaceAll('_', ' '));
        option.value = zone;
        select.append(option);
    }
    select.value = selected;
}
function field(labelText, type, value) {
    const wrapper = el('div'), label = el('label', '', labelText), input = document.createElement('input');
    input.id = `field-${++sequence}`;
    input.type = type;
    input.value = value;
    input.required = true;
    label.htmlFor = input.id;
    wrapper.append(label, input);
    return { wrapper, input };
}
function periodButton(container) {
    const button = container.querySelector('.add-period');
    if (button)
        button.hidden = container.querySelectorAll('.time-period').length >= 4;
}
function addPeriod(container, day, period) {
    const row = el('div', 'time-period'), start = field('Start', 'time', period.start), end = field('End', 'time', period.end);
    start.input.dataset.time = 'start';
    end.input.dataset.time = 'end';
    start.input.setAttribute('aria-label', `${title(day)} start time`);
    end.input.setAttribute('aria-label', `${title(day)} end time`);
    const remove = el('button', 'remove-button', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove ${day} work period`);
    remove.addEventListener('click', () => {
        row.remove();
        if (!container.querySelector('.time-period')) {
            $(`#open-${day}`).checked = false;
            renderDay(container, day, []);
            $(`#open-${day}`).focus();
        }
        else {
            periodButton(container);
            container.querySelector('.add-period').focus();
        }
        markDirty();
    });
    row.append(start.wrapper, el('span', '', 'to'), end.wrapper, remove);
    container.insertBefore(row, container.querySelector('.add-period'));
    periodButton(container);
    return start.input;
}
function renderDay(container, day, periods) {
    container.replaceChildren();
    if (!periods.length) {
        container.append(el('p', 'day-off-note', 'Day off — unavailable for appointments'));
        return;
    }
    const add = el('button', 'add-period', '+ Add a work period');
    add.type = 'button';
    add.setAttribute('aria-label', `Add a work period on ${day}`);
    add.addEventListener('click', () => {
        if (container.querySelectorAll('.time-period').length >= 4)
            return;
        const start = [...container.querySelectorAll('[data-time="end"]')].at(-1)?.value || '12:00';
        const end = start < '23:00' ? `${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}:${start.slice(3)}` : '23:59';
        addPeriod(container, day, { start, end }).focus();
        markDirty();
    });
    container.append(add);
    periods.forEach(period => addPeriod(container, day, period));
}
// Build editable rows from saved hours. Two periods on one day leave room for a break.
function renderHours(hours) {
    $('#weekly-hours').replaceChildren();
    for (const day of DAYS) {
        const row = el('div', 'day-row');
        row.dataset.day = day;
        const toggleWrap = el('div', 'day-toggle'), toggle = document.createElement('input'), label = el('label', '', title(day)), periods = el('div', 'day-periods');
        toggle.type = 'checkbox';
        toggle.id = `open-${day}`;
        toggle.checked = hours[day].length > 0;
        label.htmlFor = toggle.id;
        toggle.addEventListener('change', () => {
            renderDay(periods, day, toggle.checked ? [{ start: '09:00', end: '17:00' }] : []);
            markDirty();
        });
        toggleWrap.append(toggle, label);
        renderDay(periods, day, hours[day]);
        row.append(toggleWrap, periods);
        $('#weekly-hours').append(row);
    }
}
function addService(service = { name: '', duration: 30, priceCents: 0 }) {
    const row = el('div', 'service-edit'), name = field('Service name', 'text', service.name), duration = field('Minutes', 'number', service.duration), price = field('Price (CAD)', 'number', (service.priceCents / 100).toFixed(2));
    row.dataset.serviceId = service.id || '';
    name.input.maxLength = 100;
    name.input.placeholder = 'e.g. Classic haircut';
    name.input.dataset.service = 'name';
    Object.assign(duration.input, { min: '5', max: '480', step: '1' });
    duration.input.dataset.service = 'duration';
    Object.assign(price.input, { min: '0', max: '10000', step: '0.01' });
    price.input.dataset.service = 'price';
    const remove = el('button', 'remove-button', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove this service');
    remove.addEventListener('click', () => {
        row.remove();
        serviceState();
        markDirty();
        $('#add-service').focus();
    });
    row.append(name.wrapper, duration.wrapper, price.wrapper, remove);
    $('#service-list').append(row);
    return name.input;
}
function serviceState() {
    const count = $('#service-list').children.length;
    $('#no-services').hidden = count > 0;
    $('#add-service').disabled = count >= 30;
}
// Read the rows back into the weekly schedule for saving. A day off has an empty list.
function collectHours() {
    const weeklyHours = {};
    for (const day of DAYS) {
        weeklyHours[day] = [];
        if (!document.getElementById('open-' + day).checked) continue;
        const rows = document.querySelectorAll('[data-day="' + day + '"] .time-period');
        for (const row of rows) {
            const start = row.querySelector('[data-time="start"]').value;
            const end = row.querySelector('[data-time="end"]').value;
            weeklyHours[day].push({ start, end });
        }
    }
    return weeklyHours;
}
function summary() {
    if (!user)
        return;
    const hours = collectHours();
    const minutes = value => {
        const [h, m] = value.split(':').map(Number);
        return h * 60 + m;
    };
    let total = 0;
    for (const periods of Object.values(hours))
        for (const period of periods)
            total += Math.max(0, (minutes(period.end) - minutes(period.start)) || 0);
    $('#summary-days').textContent = `${Object.values(hours).filter(p => p.length).length} / 7`;
    $('#summary-hours').textContent = `${Math.round(total / 6) / 10} hours`;
    $('#summary-services').textContent = String($('#service-list').children.length);
    $('#summary-zone').textContent = $('#business-timezone').value.replaceAll('_', ' ');
}
// Fill the owner workspace with saved settings, then load appointments for the calendar.
function showDashboard(data) {
    user = data;
    dirty = false;
    $('#auth').hidden = true;
    $('#dashboard').hidden = false;
    $('#logout').hidden = false;
    $('#workspace-title').textContent = user.profile.businessName;
    $('#account-email').textContent = `Signed in as ${user.email}`;
    timezones(user.profile.timezone);
    for (const [key, value] of Object.entries(user.profile)) {
        const input = $('#business-form').elements.namedItem(key);
        if (input)
            input.value = value;
    }
    renderHours(user.hours);
    $('#service-list').replaceChildren();
    user.services.forEach(addService);
    serviceState();
    summary();
    $('#save-status').textContent = 'Your details are saved.';
    $('#booking-enabled').checked = user.bookingEnabled;
    window.bookboothCalendar.load(user);
}
async function submitAccount(event, endpoint) {
    event.preventDefault();
    message('');
    const form = event.currentTarget, values = Object.fromEntries(new FormData(form));
    const payload = { email: values.email, password: values.password };
    if (endpoint === '/api/register') {
        if (values.password !== values.confirm) {
            message('The passwords do not match.', true);
            $('#confirm-password').focus();
            return;
        }
        payload.profile = {
            ownerName: values.ownerName,
            businessName: values.businessName,
            category: values.category,
            phone: '',
            address: '',
            website: '',
            bio: '',
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Toronto'
        };
    }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    try {
        const data = await api(endpoint, 'POST', payload);
        form.reset();
        showDashboard(data);
        message(endpoint === '/api/register' ? 'Your account is ready. Review the default weekday hours, add your details and services, then save your changes.' : 'Welcome back. Your workspace is ready.');
        history.replaceState(null, '', '/account');
        window.scrollTo({ top: 0 });
    }
    catch (error) {
        message(error.message, true);
    }
    finally {
        button.disabled = false;
    }
}
$('#show-register').addEventListener('click', () => {
    authMode('register');
    message('');
});
$('#show-login').addEventListener('click', () => {
    authMode('login');
    message('');
});
$('#register-form').addEventListener('submit', event => submitAccount(event, '/api/register'));
$('#login-form').addEventListener('submit', event => submitAccount(event, '/api/login'));
$('#add-service').addEventListener('click', () => {
    if ($('#service-list').children.length < 30) {
        addService().focus();
        serviceState();
        markDirty();
    }
});
$('#business-form').addEventListener('input', markDirty);
$('#business-form').addEventListener('change', markDirty);
$('#business-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving)
        return;
    message('');
    const form = event.currentTarget;
    const profile = {};
    for (const key of Object.keys(user.profile)) {
        profile[key] = form.elements.namedItem(key).value;
    }
    const hours = collectHours();
    for (const [day, periods] of Object.entries(hours)) {
        const sorted = [...periods].sort((a, b) => a.start.localeCompare(b.start));
        for (let i = 0; i < sorted.length; i++) {
            if (sorted[i].start >= sorted[i].end) {
                message(`On ${title(day)}, the end time must be after the start time.`, true);
                return;
            }
            if (i && sorted[i].start < sorted[i - 1].end) {
                message(`The work periods on ${title(day)} overlap. Please adjust them.`, true);
                return;
            }
        }
    }
    const services = [...document.querySelectorAll('.service-edit')].map(row => ({
        id: row.dataset.serviceId || undefined,
        name: row.querySelector('[data-service="name"]').value,
        duration: Number(row.querySelector('[data-service="duration"]').value),
        priceCents: Math.round(Number(row.querySelector('[data-service="price"]').value) * 100)
    }));
    saving = true;
    const controls = [...form.querySelectorAll('input,select,textarea,button')], disabled = new Set(controls.filter(c => c.disabled));
    controls.forEach(c => {
        c.disabled = true;
    });
    $('#logout').disabled = true;
    $('#save-status').textContent = 'Saving your workspace…';
    try {
        user = await api('/api/business', 'PUT', {
            profile,
            hours,
            services,
            bookingEnabled: $('#booking-enabled').checked
        });
        dirty = false;
        document.querySelectorAll('.service-edit').forEach((row, i) => {
            row.dataset.serviceId = user.services[i].id;
        });
        $('#workspace-title').textContent = user.profile.businessName;
        $('#save-status').textContent = 'All changes saved.';
        summary();
        window.bookboothCalendar.load(user);
        message('Business details, availability, and services saved.');
    }
    catch (error) {
        $('#save-status').textContent = 'Not saved. Your changes are still in this form.';
        message(error.status === 401 ? 'Your session expired. Keep a copy of unsaved changes, then refresh and log in again.' : error.message, true);
    }
    finally {
        saving = false;
        controls.forEach(c => {
            c.disabled = disabled.has(c);
        });
        $('#logout').disabled = false;
    }
});
$('#logout').addEventListener('click', async () => {
    if (dirty && !window.confirm('Log out and discard your unsaved changes?'))
        return;
    $('#logout').disabled = true;
    try {
        await api('/api/logout', 'POST');
        showAuth('login');
        $('#business-form').reset();
        $('#weekly-hours').replaceChildren();
        $('#service-list').replaceChildren();
        message('You have been logged out.');
    }
    catch (error) {
        message(error.message, true);
    }
    finally {
        $('#logout').disabled = false;
    }
});
window.addEventListener('beforeunload', event => {
    if (dirty) {
        event.preventDefault();
        event.returnValue = '';
    }
});
(async () => {
    try {
        if (location.protocol === 'file:')
            throw new Error('Start BookBooth with node server.mjs, then open http://localhost:3000. Accounts require the local server.');
        showDashboard(await api('/api/me'));
    }
    catch (error) {
        showAuth(new URLSearchParams(location.search).get('mode') === 'login' ? 'login' : 'register');
        if (error.status !== 401)
            message(error.message, true);
    }
    finally {
        $('#loading').hidden = true;
    }
})();
