/**
 * events.js — Events listing, search/filter/sort, home countdown & news, details, and event registration
 */
(function () {
  'use strict';

  const {
    STORAGE_KEYS,
    readStorage,
    writeStorage,
    generateId,
    escapeHTML,
    getQueryParam,
    formatDateArabic,
    getSession,
    showAlert,
    renderMediaFallbackHTML
  } = window.ClubPortal;

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function getActiveRegistrationsCount(eventId, registrations) {
    return registrations.filter(
      (reg) => reg.eventId === eventId && reg.status !== 'مرفوض'
    ).length;
  }

  function getRemainingSeats(event, registrations) {
    const max = Math.max(0, Number(event.maxAttendees) || 0);
    const taken = getActiveRegistrationsCount(event.id, registrations);
    return Math.max(0, max - taken);
  }

  function getUpcomingEvents(events) {
    const now = Date.now();
    return events
      .filter((ev) => {
        const ts = new Date(ev.date).getTime();
        return !Number.isNaN(ts) && ts >= now;
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  function renderEventImage(event) {
    if (event.image) {
      return `<img src="${escapeHTML(event.image)}" alt="${escapeHTML(event.name)}" loading="lazy" />`;
    }
    return renderMediaFallbackHTML(event.type || 'فعالية النادي');
  }

  function initHomePage() {
    const nearestContainer = document.getElementById('home-nearest-event');
    const newsContainer = document.getElementById('home-news-list');
    if (!nearestContainer && !newsContainer) return;

    if (nearestContainer) {
      const events = readStorage(STORAGE_KEYS.EVENTS, []);
      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
      const upcoming = getUpcomingEvents(events);

      if (upcoming.length === 0) {
        nearestContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد فعاليات قادمة بعد</h3>
            <p>سيتم عرض أقرب فعالية هنا مع عداد تنازلي مباشر فور إضافتها من قبل إدارة النادي.</p>
            <a href="events.html" class="btn btn-outline">الانتقال إلى صفحة الفعاليات</a>
          </div>
        `;
      } else {
        const nearest = upcoming[0];
        const remaining = getRemainingSeats(nearest, registrations);
        const isFull = remaining <= 0;

        nearestContainer.innerHTML = `
          <div class="spotlight-card">
            <div>
              <span class="badge-important" style="margin-bottom:0.75rem;">أقرب فعالية قادمة</span>
              <h2 style="margin-bottom:0.5rem;">${escapeHTML(nearest.name)}</h2>
              <p class="meta-line" style="margin-bottom:0.85rem;">
                <span>${escapeHTML(nearest.type)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${formatDateArabic(nearest.date)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(nearest.location)}</span>
              </p>
              <p class="text-muted" style="margin-bottom:1.25rem;">${escapeHTML(nearest.description)}</p>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:0.85rem;">
                <a href="event-details.html?id=${encodeURIComponent(nearest.id)}" class="btn btn-primary">عرض التفاصيل</a>
                ${
                  isFull
                    ? '<button type="button" class="btn btn-action" disabled>اكتمل العدد</button>'
                    : `<a href="register-event.html?id=${encodeURIComponent(nearest.id)}" class="btn btn-action">سجل الآن (${remaining} مقعداً متاحاً)</a>`
                }
              </div>
            </div>
            <div>
              <p style="font-weight:700;margin-bottom:0.75rem;color:var(--dark-navy);">العد التنازلي لانطلاق الفعالية</p>
              <div class="countdown-grid" id="home-countdown" aria-live="polite">
                <div class="countdown-unit">
                  <span class="countdown-value" id="cd-days">00</span>
                  <span class="countdown-label">يوم</span>
                </div>
                <div class="countdown-unit">
                  <span class="countdown-value" id="cd-hours">00</span>
                  <span class="countdown-label">ساعة</span>
                </div>
                <div class="countdown-unit">
                  <span class="countdown-value" id="cd-minutes">00</span>
                  <span class="countdown-label">دقيقة</span>
                </div>
                <div class="countdown-unit">
                  <span class="countdown-value" id="cd-seconds">00</span>
                  <span class="countdown-label">ثانية</span>
                </div>
              </div>
            </div>
          </div>
        `;

        const targetTime = new Date(nearest.date).getTime();
        const pad = (n) => String(Math.max(0, n)).padStart(2, '0');

        function updateCountdown() {
          const diff = targetTime - Date.now();
          const daysEl = document.getElementById('cd-days');
          const hoursEl = document.getElementById('cd-hours');
          const minsEl = document.getElementById('cd-minutes');
          const secsEl = document.getElementById('cd-seconds');
          if (!daysEl || !hoursEl || !minsEl || !secsEl) return;

          if (diff <= 0) {
            daysEl.textContent = '00';
            hoursEl.textContent = '00';
            minsEl.textContent = '00';
            secsEl.textContent = '00';
            return;
          }

          const days = Math.floor(diff / (1000 * 60 * 60 * 24));
          const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
          const mins = Math.floor((diff / (1000 * 60)) % 60);
          const secs = Math.floor((diff / 1000) % 60);

          daysEl.textContent = pad(days);
          hoursEl.textContent = pad(hours);
          minsEl.textContent = pad(mins);
          secsEl.textContent = pad(secs);
        }

        updateCountdown();
        setInterval(updateCountdown, 1000);
      }
    }

    if (newsContainer) {
      const newsItems = readStorage(STORAGE_KEYS.NEWS, []);
      if (newsItems.length === 0) {
        newsContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد أخبار بعد</h3>
            <p>ستظهر آخر أخبار وإعلانات النادي هنا فور نشرها من لوحة التحكم.</p>
          </div>
        `;
      } else {
        const sortedNews = [...newsItems].sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );
        const cards = sortedNews
          .slice(0, 6)
          .map(
            (item) => `
              <article class="card">
                <p class="meta-line">
                  <span>إعلان النادي</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span class="tabular-nums">${formatDateArabic(item.date, false)}</span>
                </p>
                <h3>${escapeHTML(item.title)}</h3>
                <p class="text-muted">${escapeHTML(item.content)}</p>
              </article>
            `
          )
          .join('');
        newsContainer.innerHTML = `<div class="grid-3">${cards}</div>`;
      }
    }
  }

  function initEventsPage() {
    const gridContainer = document.getElementById('events-grid-container');
    if (!gridContainer) return;

    const searchInput = document.getElementById('events-search');
    const sortSelect = document.getElementById('events-sort');
    const filterButtons = document.querySelectorAll('[data-event-type]');
    let selectedType = 'الكل';

    function renderEventsList() {
      const events = readStorage(STORAGE_KEYS.EVENTS, []);
      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);

      if (events.length === 0) {
        gridContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد فعاليات قادمة بعد</h3>
            <p>لم تتم إضافة أي فعاليات حتى الآن. تابع البوابة قريباً للاطلاع على الأنشطة والورش الجديدة.</p>
          </div>
        `;
        return;
      }

      const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const sortMode = sortSelect ? sortSelect.value : 'nearest';

      let filtered = events.filter((ev) => {
        const matchesType = selectedType === 'الكل' || ev.type === selectedType;
        const matchesName = !query || ev.name.toLowerCase().includes(query);
        return matchesType && matchesName;
      });

      filtered = filtered.sort((a, b) => {
        if (sortMode === 'farthest') {
          return new Date(b.date).getTime() - new Date(a.date).getTime();
        }
        if (sortMode === 'seats') {
          return getRemainingSeats(b, registrations) - getRemainingSeats(a, registrations);
        }
        if (sortMode === 'title') {
          return a.name.localeCompare(b.name, 'ar');
        }
        return new Date(a.date).getTime() - new Date(b.date).getTime();
      });

      if (filtered.length === 0) {
        gridContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد فعاليات تطابق بحثك</h3>
            <p>جرب إزالة عوامل التصفية أو البحث باسم فعالية مختلف.</p>
          </div>
        `;
        return;
      }

      const cardsHTML = filtered
        .map((ev) => {
          const remaining = getRemainingSeats(ev, registrations);
          const isFull = remaining <= 0;

          return `
            <article class="card card-interactive event-card">
              <div class="event-card-media">
                ${renderEventImage(ev)}
              </div>
              <div class="event-card-body">
                <p class="meta-line">
                  <span>${escapeHTML(ev.type)}</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span class="tabular-nums">${formatDateArabic(ev.date, false)}</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span>${escapeHTML(ev.location)}</span>
                </p>
                <h3 class="event-card-title">${escapeHTML(ev.name)}</h3>
                <p class="event-card-excerpt">${escapeHTML(ev.description)}</p>
                <div class="event-card-footer">
                  <span class="seats-info ${isFull ? 'seats-full' : ''}">
                    ${isFull ? 'اكتمل العدد' : `المقاعد المتبقية: ${remaining}`}
                  </span>
                  <a href="event-details.html?id=${encodeURIComponent(ev.id)}" class="btn btn-sm btn-primary">
                    التفاصيل
                  </a>
                </div>
              </div>
            </article>
          `;
        })
        .join('');

      gridContainer.innerHTML = `<div class="grid-3">${cardsHTML}</div>`;
    }

    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        filterButtons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        selectedType = btn.getAttribute('data-event-type') || 'الكل';
        renderEventsList();
      });
    });

    if (searchInput) searchInput.addEventListener('input', renderEventsList);
    if (sortSelect) sortSelect.addEventListener('change', renderEventsList);

    renderEventsList();
  }

  function initEventDetailsPage() {
    const container = document.getElementById('event-details-container');
    if (!container) return;

    const eventId = getQueryParam('id');
    const events = readStorage(STORAGE_KEYS.EVENTS, []);
    const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
    const event = events.find((ev) => ev.id === eventId);

    if (!event) {
      container.innerHTML = `
        <div class="empty-state">
          <h2>الفعالية غير موجودة</h2>
          <p>تعذر العثور على الفعالية المطلوبة. ربما تم حذفها أو أن الرابط غير مكتمل.</p>
          <a href="events.html" class="btn btn-primary">العودة إلى الفعاليات</a>
        </div>
      `;
      return;
    }

    const remaining = getRemainingSeats(event, registrations);
    const activeCount = getActiveRegistrationsCount(event.id, registrations);
    const isFull = remaining <= 0;

    container.innerHTML = `
      <div class="card" style="padding:2rem;">
        <div class="details-grid">
          <div class="details-media">
            ${renderEventImage(event)}
          </div>
          <div style="display:flex;flex-direction:column;gap:1.1rem;">
            <p class="meta-line">
              <span>${escapeHTML(event.type)}</span>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>${formatDateArabic(event.date)}</span>
            </p>
            <h1>${escapeHTML(event.name)}</h1>
            <p>${escapeHTML(event.description)}</p>

            <div class="details-specs">
              <div>
                <span class="spec-label">المكان</span>
                <span class="spec-value">${escapeHTML(event.location)}</span>
              </div>
              <div>
                <span class="spec-label">الحد الأقصى للحضور</span>
                <span class="spec-value">${Number(event.maxAttendees)} مقعد</span>
              </div>
              <div>
                <span class="spec-label">المسجلون حالياً</span>
                <span class="spec-value">${activeCount}</span>
              </div>
              <div>
                <span class="spec-label">المقاعد المتبقية</span>
                <span class="spec-value ${isFull ? 'seats-full' : ''}">
                  ${isFull ? '0 (اكتمل العدد)' : remaining}
                </span>
              </div>
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:0.85rem;margin-top:0.5rem;">
              ${
                isFull
                  ? '<button type="button" class="btn btn-action" disabled>اكتمل العدد</button>'
                  : `<a href="register-event.html?id=${encodeURIComponent(event.id)}" class="btn btn-action">سجل في الفعالية</a>`
              }
              <a href="events.html" class="btn btn-outline">العودة للفعاليات</a>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function initRegisterEventPage() {
    const form = document.getElementById('register-event-form');
    const wrapper = document.getElementById('register-event-wrapper');
    if (!form || !wrapper) return;

    const eventId = getQueryParam('id');
    const events = readStorage(STORAGE_KEYS.EVENTS, []);
    const event = events.find((ev) => ev.id === eventId);

    if (!event) {
      wrapper.innerHTML = `
        <div class="empty-state">
          <h2>الفعالية غير متوفرة</h2>
          <p>يرجى اختيار فعالية صالحة من صفحة الفعاليات قبل إتمام التسجيل.</p>
          <a href="events.html" class="btn btn-primary">تصفح الفعاليات</a>
        </div>
      `;
      return;
    }

    const {
      populateCollegeDepartmentSelects
    } = window.ClubPortal;

    const eventNameInput = document.getElementById('reg-event-name');
    const seatsStatusEl = document.getElementById('reg-event-seats-status');
    const nameInput = document.getElementById('student-name');
    const emailInput = document.getElementById('student-email');
    const phoneInput = document.getElementById('student-phone');
    const collegeSelect = document.getElementById('student-college');
    const departmentSelect = document.getElementById('student-department');
    const submitBtn = document.getElementById('reg-event-submit');
    const alertBox = document.getElementById('reg-event-alert');

    const nameErr = document.getElementById('student-name-error');
    const emailErr = document.getElementById('student-email-error');
    const phoneErr = document.getElementById('student-phone-error');
    const collegeErr = document.getElementById('student-college-error');
    const deptErr = document.getElementById('student-department-error');

    eventNameInput.value = event.name;

    const session = getSession();
    if (session) {
      if (!nameInput.value) nameInput.value = session.name || '';
      if (!emailInput.value) emailInput.value = session.email || '';
    }

    populateCollegeDepartmentSelects(
      collegeSelect,
      departmentSelect,
      session ? session.college : '',
      session ? session.department : ''
    );

    function refreshSeatsBadge() {
      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
      const remaining = getRemainingSeats(event, registrations);
      if (remaining <= 0) {
        seatsStatusEl.textContent = 'اكتمل العدد — لا توجد مقاعد متاحة حالياً';
        seatsStatusEl.className = 'badge-important';
        submitBtn.disabled = true;
        submitBtn.textContent = 'اكتمل العدد';
      } else {
        seatsStatusEl.textContent = `المقاعد المتاحة: ${remaining}`;
        seatsStatusEl.className = 'badge-purple tabular-nums';
        submitBtn.disabled = false;
        submitBtn.textContent = 'تأكيد التسجيل في الفعالية';
      }
      return remaining;
    }

    refreshSeatsBadge();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      nameErr.textContent = '';
      emailErr.textContent = '';
      phoneErr.textContent = '';
      if (collegeErr) collegeErr.textContent = '';
      if (deptErr) deptErr.textContent = '';

      const currentRemaining = refreshSeatsBadge();
      if (currentRemaining <= 0) {
        showAlert(alertBox, 'عذراً، اكتمل العدد في هذه الفعالية.', 'error');
        return;
      }

      const studentName = nameInput.value.trim();
      const studentEmail = emailInput.value.trim().toLowerCase();
      const studentPhone = phoneInput.value.trim();
      const college = collegeSelect ? collegeSelect.value : '';
      const department = departmentSelect ? departmentSelect.value : '';
      const faculty = college && department ? `${college} — ${department}` : college;
      let valid = true;

      if (studentName.length < 3) {
        nameErr.textContent = 'يرجى إدخال اسم الطالب كاملاً.';
        valid = false;
      }
      if (!EMAIL_REGEX.test(studentEmail)) {
        emailErr.textContent = 'صيغة البريد الإلكتروني غير صحيحة.';
        valid = false;
      }
      if (!/^[0-9+\-\s]{8,16}$/.test(studentPhone)) {
        phoneErr.textContent = 'يرجى إدخال رقم هاتف صحيح (8 أرقام على الأقل).';
        valid = false;
      }
      if (!college) {
        if (collegeErr) collegeErr.textContent = 'يرجى اختيار الكلية.';
        valid = false;
      }
      if (!department) {
        if (deptErr) deptErr.textContent = 'يرجى اختيار القسم / البرنامج.';
        valid = false;
      }
      if (!valid) return;

      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
      const alreadyRegistered = registrations.some(
        (r) =>
          r.eventId === event.id &&
          r.studentEmail.toLowerCase() === studentEmail &&
          r.status !== 'مرفوض'
      );

      if (alreadyRegistered) {
        showAlert(
          alertBox,
          'أنت مسجل مسبقاً في هذه الفعالية بهذا البريد الإلكتروني.',
          'error'
        );
        return;
      }

      const newRegistration = {
        id: generateId('reg'),
        eventId: event.id,
        eventName: event.name,
        userId: session ? session.id : null,
        studentName,
        studentEmail,
        studentPhone,
        college,
        department,
        faculty,
        status: 'قيد المراجعة',
        createdAt: new Date().toISOString()
      };

      registrations.push(newRegistration);
      writeStorage(STORAGE_KEYS.REGISTRATIONS, registrations);

      refreshSeatsBadge();
      form.reset();
      eventNameInput.value = event.name;
      populateCollegeDepartmentSelects(
        collegeSelect,
        departmentSelect,
        session ? session.college : '',
        session ? session.department : ''
      );

      showAlert(
        alertBox,
        'تم تسجيلك في الفعالية بنجاح! يمكنك متابعة حالة التسجيل من ملفك الشخصي.',
        'success'
      );
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initHomePage();
    initEventsPage();
    initEventDetailsPage();
    initRegisterEventPage();
  });

  window.ClubEvents = {
    getRemainingSeats,
    getUpcomingEvents
  };
})();
