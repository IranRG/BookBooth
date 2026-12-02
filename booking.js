'use strict';
const getElement = s => document.querySelector(s), money = n => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(n / 100);
let business = null, selectedSlot = null, slotsGeneration = 0, requestKey = crypto.randomUUID(), submitting = false, lastAttempt = '';
const businessSlug = new URLSearchParams(location.search).get('business');
let reviewRequestKey = crypto.randomUUID(), lastReviewAttempt = '';
function ratingLabel(data) {
    return data.reviewCount ? `★ ${data.averageRating.toFixed(1)} / 5 · ${data.reviewCount} ${data.reviewCount === 1 ? 'review' : 'reviews'}` : 'No reviews yet';
}
function displayReviews(data) {
    getElement('#business-rating').textContent = ratingLabel(data);
    const list = getElement('#business-review-list');
    list.replaceChildren();
    for (const item of data.reviews) {
        const entry = makeElement('article', 'guest-review');
        entry.append(makeElement('strong', '', `${'★'.repeat(item.rating)}${'☆'.repeat(5 - item.rating)} · ${item.rating} / 5`));
        if (item.comment) entry.append(makeElement('p', '', item.comment));
        list.append(entry);
    }
}
getElement('#business-review-form').addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button');
    if (button.disabled) return;
    const values = new FormData(form);
    const payload = { rating: Number(values.get('rating')), comment: values.get('comment') };
    const attempt = JSON.stringify(payload);
    if (lastReviewAttempt && lastReviewAttempt !== attempt) reviewRequestKey = crypto.randomUUID();
    lastReviewAttempt = attempt;
    button.disabled = true;
    getElement('#review-message').textContent = 'Saving review…';
    try {
        const result = await bookingApi(`/api/public/businesses/${business.slug}/reviews`, 'POST', { ...payload, requestKey: reviewRequestKey });
        displayReviews(result);
        form.hidden = true;
        getElement('#review-message').textContent = 'Thank you for your review!';
    } catch (error) {
        getElement('#review-message').textContent = error.status ? error.message : 'Connection lost. Retry your review to check whether it was saved.';
    } finally {
        button.disabled = false;
    }
});
function makeElement(tag, className, text) {
    const n = document.createElement(tag);
    if (className)
        n.className = className;
    if (text !== undefined)
        n.textContent = text;
    return n;
}
function notice(text, error = false) {
    const n = getElement('#booking-message');
    n.textContent = text;
    n.hidden = !text;
    n.classList.toggle('error', error);
    if (error) {
        n.focus();
        n.scrollIntoView({ block: 'start' });
    }
}
async function bookingApi(url, method = 'GET', body) {
    let res;
    try {
        res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    }
    catch {
        throw new Error('Connection lost. Your booking may have been received. Retry without changing your details to safely check it.');
    }
    const data = await res.json();
    if (!res.ok) {
        const error = new Error(data.error || 'Please try again.');
        error.status = res.status;
        throw error;
    }
    return data;
}
function service() {
    return business?.services.find(s => s.id === getElement('#booking-service').value);
}
function timeLabel(start) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: business.timezone,
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short'
    }).format(new Date(start));
}
function visitLabel(start) {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: business.timezone,
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short'
    }).format(new Date(start));
}
function review() {
    const s = service();
    getElement('#booking-review').textContent = s && selectedSlot ? `${s.name} · ${s.duration} min · ${money(s.priceCents)} CAD — ${visitLabel(selectedSlot.start)}` : 'Choose a service and an available time.';
    getElement('#confirm-booking').disabled = !s || !selectedSlot || submitting;
}
// Changing the service or date replaces the available times. Selecting a time does not reserve it.
async function loadSlots() {
    const generation = ++slotsGeneration;
    selectedSlot = null;
    review();
    const grid = getElement('#available-slots');
    grid.replaceChildren();
    const s = service(), date = getElement('#booking-date').value;
    if (!s || !date) {
        getElement('#slot-help').textContent = 'Choose a service and date to see available times.';
        return;
    }
    getElement('#slot-help').textContent = 'Checking availability…';
    try {
        const data = await bookingApi(`/api/public/businesses/${business.slug}/slots?service=${encodeURIComponent(s.id)}&date=${encodeURIComponent(date)}`);
        // Ignore a slow reply for an earlier selection so Monday never overwrites Tuesday.
        if (generation !== slotsGeneration)
            return;
        getElement('#slot-help').textContent = data.slots.length ? `Times in ${business.timezone.replaceAll('_', ' ')}.` : 'No openings. Try another date or service.';
        for (const slot of data.slots) {
            const label = makeElement('label', 'slot-choice'), input = document.createElement('input');
            input.type = 'radio';
            input.name = 'slot';
            input.value = slot.start;
            input.required = true;
            input.addEventListener('change', () => {
                selectedSlot = slot;
                review();
            });
            label.append(input, makeElement('span', '', timeLabel(slot.start)));
            grid.append(label);
        }
    }
    catch (error) {
        if (generation === slotsGeneration)
            getElement('#slot-help').textContent = error.message;
    }
}
function displayBusiness(data) {
    business = data;
    getElement('#business-rating').textContent = ratingLabel(data);
    bookingApi(`/api/public/businesses/${data.slug}/reviews`).then(result => {
        // A slow initial reply must not overwrite a review just submitted.
        if (!getElement('#business-review-form').hidden) displayReviews(result);
    }).catch(() => {
        getElement('#review-message').textContent = 'Reviews could not be loaded. Refresh to try again.';
    });
    getElement('#booking-loading').hidden = true;
    getElement('#booking-workspace').hidden = false;
    getElement('#page-title').textContent = data.businessName;
    getElement('#page-intro').hidden = true;
    getElement('#business-category').textContent = data.category;
    getElement('#business-bio').textContent = data.bio;
    getElement('#business-address').textContent = data.address;
    getElement('#business-phone').textContent = data.phone ? `Contact: ${data.phone}` : '';
    const select = getElement('#booking-service');
    select.replaceChildren();
    for (const s of data.services) {
        const option = makeElement('option', '', `${s.name} — ${s.duration} min — ${money(s.priceCents)} CAD`);
        option.value = s.id;
        select.append(option);
    }
    getElement('#booking-date').min = data.today;
    getElement('#booking-date').max = data.lastDate;
    getElement('#booking-date').value = data.today;
    if (!data.services.length) {
        notice('This business has no bookable services yet.');
    }
    loadSlots();
}
getElement('#booking-service').addEventListener('change', loadSlots);
getElement('#booking-date').addEventListener('change', loadSlots);
getElement('#guest-booking-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting || !selectedSlot || !service())
        return;
    notice('');
    const s = service(), values = Object.fromEntries(new FormData(event.currentTarget));
    const payload = {
        serviceId: s.id,
        serviceVersion: s.version,
        start: selectedSlot.start,
        guestName: values.guestName,
        guestEmail: values.guestEmail,
        guestPhone: values.guestPhone,
        notes: values.notes
    };
    // Reuse the request key for an unchanged retry, for example if the confirmation response was lost.
    const attempt = JSON.stringify(payload);
    if (lastAttempt && lastAttempt !== attempt)
        requestKey = crypto.randomUUID();
    lastAttempt = attempt;
    payload.requestKey = requestKey;
    submitting = true;
    const controls = [...event.currentTarget.querySelectorAll('input,select,textarea,button')];
    controls.forEach(n => n.disabled = true);
    getElement('#confirm-booking').textContent = 'Confirming your booking…';
    try {
        const booked = await bookingApi(`/api/public/businesses/${business.slug}/bookings`, 'POST', payload);
        getElement('#guest-booking-form').hidden = true;
        getElement('#booking-confirmation').hidden = false;
        const details = getElement('#confirmation-details');
        details.replaceChildren();
        const emailMessages = {
            sent: 'Your confirmation email has been submitted for delivery. Check your inbox and spam folder.',
            preview: 'Demo mode: an email preview was saved. No email was sent.',
            pending: 'Your booking is confirmed. Email delivery has not been confirmed yet.',
            failed: 'Your booking is confirmed, but we could not confirm email delivery. Keep your reference.'
        };
        getElement('#confirmation-email').textContent = emailMessages[booked.emailStatus] || 'Your booking is confirmed. Keep your reference.';
        for (const [name, value] of [['Business', business.businessName], ['Service', `${booked.serviceName} · ${booked.duration} minutes`], ['When', visitLabel(booked.start)], ['For', booked.guestName], ['Total', `${money(booked.priceCents)} CAD · Pay in person`], ['Booking reference', booked.id.toUpperCase()]]) {
            const p = makeElement('p');
            p.append(makeElement('strong', '', `${name}: `), document.createTextNode(value));
            details.append(p);
        }
        getElement('#booking-confirmation').focus();
        getElement('#booking-confirmation').scrollIntoView({ block: 'start' });
    }
    catch (error) {
        notice(error.message, true);
        if (error.status === 409) {
            await loadSlots();
        }
    }
    finally {
        submitting = false;
        controls.forEach(n => n.disabled = false);
        getElement('#confirm-booking').textContent = 'Confirm booking';
        review();
    }
});
getElement('#book-another').addEventListener('click', () => {
    getElement('#booking-confirmation').hidden = true;
    getElement('#guest-booking-form').hidden = false;
    getElement('#guest-booking-form').reset();
    requestKey = crypto.randomUUID();
    lastAttempt = '';
    getElement('#booking-date').value = business.today;
    loadSlots();
    getElement('#booking-service').focus();
});
(async () => {
    try {
        if (businessSlug) {
            displayBusiness(await bookingApi(`/api/public/businesses/${encodeURIComponent(businessSlug)}`));
            return;
        }
        const businesses = await bookingApi('/api/public/businesses'), directory = getElement('#business-directory');
        directory.hidden = false;
        if (!businesses.length) {
            directory.append(makeElement('p', 'empty-state', 'No businesses are accepting bookings yet.'));
            return;
        }
        for (const item of businesses) {
            const card = makeElement('article', 'panel directory-card');
            card.append(makeElement('p', 'eyebrow', item.category), makeElement('h2', '', item.businessName), makeElement('p', 'muted', item.address || item.timezone.replaceAll('_', ' ')));
            const link = makeElement('a', 'button', 'View times');
            card.append(makeElement('p', 'business-rating', ratingLabel(item)));
            link.href = `/book?business=${encodeURIComponent(item.slug)}`;
            card.append(link);
            directory.append(card);
        }
    }
    catch (error) {
        notice(error.message, true);
    }
    finally {
        getElement('#booking-loading').hidden = true;
    }
})();
