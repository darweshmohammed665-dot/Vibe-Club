/**
 * events.js — Events listing, search/filter/sort, home countdown & news, details, and atomic event registration via Firestore
 */
(function () {
  'use strict';

  const {
    escapeHTML,
    getQueryParam,
    getDateMillis,
    formatDateArabic,
    waitForClubFirebase,
    showAlert,
    renderMediaFallbackHTML,
    populateCollegeDepartmentSelects,
    setSessionCache,
    renderNavbar
  } = window.ClubPortal;

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function getRemainingSeats(event) {
    const max = Math.max(0, Number(event.maxAttendees) || 0);
    const taken = Math.max(0, Number(event.registeredCount) || 0);
    return Math.max(0, max - taken);
  }

  function getUpcomingEvents(events) {
    const now = Date.now();
    return events
      .filter((ev) => {
        const ts = getDateMillis(ev.date);
        return ts >= now;
      })
      .sort((a, b) => getDateMillis(a.date) - getDateMillis(b.date));
  }

  function renderEventImage(event) {
    if (event.image) {
      return `<img src="${escapeHTML(event.image)}" alt="${escapeHTML(event.name)}" loading="lazy" />`;
    }
    return renderMediaFallbackHTML(event.type || 'فعالية النادي');
  }

  async function initHomePage(fb) {
    const nearestContainer = document.getElementById('home-nearest-event');
    const newsContainer = document.getElementById('home-news-list');
    if (!nearestContainer && !newsContainer) return;

    const { collection, getDocs, query, orderBy, limit } = fb.firestoreFns;

    if (nearestContainer) {
      let events = [];
      try {
        const snap = await getDocs(query(collection(fb.db, 'events'), limit(50)));
        events = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.LIST, 'events');
        } catch {
          nearestContainer.innerHTML = '<div class="alert alert-error">تعذر تحميل الفعاليات القادمة حالياً.</div>';
          events = null;
        }
      }

      if (events !== null) {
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
          const remaining = getRemainingSeats(nearest);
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

          const targetTime = getDateMillis(nearest.date);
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
    }

    if (newsContainer) {
      let newsItems = [];
      try {
        const snap = await getDocs(
          query(collection(fb.db, 'news'), orderBy('createdAt', 'desc'), limit(6))
        );
        newsItems = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.LIST, 'news');
        } catch {
          newsContainer.innerHTML = '<div class="alert alert-error">تعذر تحميل الأخبار حالياً.</div>';
          return;
        }
      }

      if (newsItems.length === 0) {
        newsContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد أخبار بعد</h3>
            <p>ستظهر آخر أخبار وإعلانات النادي هنا فور نشرها من لوحة التحكم.</p>
          </div>
        `;
      } else {
        const cards = newsItems
          .map(
            (item) => `
              <article class="card">
                <p class="meta-line">
                  <span>إعلان النادي</span>
                  <span class="meta-sep" aria-hidden="true">·</span>
                  <span class="tabular-nums">${formatDateArabic(item.createdAt, false)}</span>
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

  async function initEventsPage(fb) {
    const gridContainer = document.getElementById('events-grid-container');
    if (!gridContainer) return;

    const searchInput = document.getElementById('events-search');
    const sortSelect = document.getElementById('events-sort');
    const filterButtons = document.querySelectorAll('[data-event-type]');
    let selectedType = 'الكل';
    let cachedEvents = [];

    function renderEventsList() {
      if (cachedEvents.length === 0) {
        gridContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد فعاليات قادمة بعد</h3>
            <p>لم تتم إضافة أي فعاليات حتى الآن. تابع البوابة قريباً للاطلاع على الأنشطة والورش الجديدة.</p>
          </div>
        `;
        return;
      }

      const queryText = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const sortMode = sortSelect ? sortSelect.value : 'nearest';

      let filtered = cachedEvents.filter((ev) => {
        const matchesType = selectedType === 'الكل' || ev.type === selectedType;
        const matchesName = !queryText || (ev.name && ev.name.toLowerCase().includes(queryText));
        return matchesType && matchesName;
      });

      filtered = filtered.sort((a, b) => {
        if (sortMode === 'farthest') {
          return getDateMillis(b.date) - getDateMillis(a.date);
        }
        if (sortMode === 'seats') {
          return getRemainingSeats(b) - getRemainingSeats(a);
        }
        if (sortMode === 'title') {
          return (a.name || '').localeCompare(b.name || '', 'ar');
        }
        return getDateMillis(a.date) - getDateMillis(b.date);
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
          const remaining = getRemainingSeats(ev);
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

    gridContainer.innerHTML = '<p class="text-muted">جاري تحميل الفعاليات...</p>';
    try {
      const { collection, getDocs, query, limit } = fb.firestoreFns;
      const snap = await getDocs(query(collection(fb.db, 'events'), limit(100)));
      cachedEvents = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderEventsList();
    } catch (error) {
      try {
        fb.handleFirestoreError(error, fb.OperationType.LIST, 'events');
      } catch {
        gridContainer.innerHTML = '<div class="alert alert-error">تعذر تحميل الفعاليات حالياً.</div>';
      }
    }
  }

  async function initEventDetailsPage(fb) {
    const container = document.getElementById('event-details-container');
    if (!container) return;

    const eventId = getQueryParam('id');
    if (!eventId) {
      container.innerHTML = `
        <div class="empty-state">
          <h2>الفعالية غير موجودة</h2>
          <p>تعذر العثور على الفعالية المطلوبة. ربما تم حذفها أو أن الرابط غير مكتمل.</p>
          <a href="events.html" class="btn btn-primary">العودة إلى الفعاليات</a>
        </div>
      `;
      return;
    }

    container.innerHTML = '<p class="text-muted">جاري تحميل تفاصيل الفعالية...</p>';
    let event = null;
    try {
      const { doc, getDoc } = fb.firestoreFns;
      const snap = await getDoc(doc(fb.db, 'events', eventId));
      if (snap.exists()) {
        event = { id: snap.id, ...snap.data() };
      }
    } catch (error) {
      try {
        fb.handleFirestoreError(error, fb.OperationType.GET, `events/${eventId}`);
      } catch {
        container.innerHTML = '<div class="alert alert-error">تعذر تحميل تفاصيل الفعالية حالياً.</div>';
        return;
      }
    }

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

    const remaining = getRemainingSeats(event);
    const activeCount = Math.max(0, Number(event.registeredCount) || 0);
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

  async function initRegisterEventPage(fb) {
    const form = document.getElementById('register-event-form');
    const wrapper = document.getElementById('register-event-wrapper');
    if (!form || !wrapper) return;

    const eventId = getQueryParam('id');
    if (!eventId) {
      wrapper.innerHTML = `
        <div class="empty-state">
          <h2>الفعالية غير متوفرة</h2>
          <p>يرجى اختيار فعالية صالحة من صفحة الفعاليات قبل إتمام التسجيل.</p>
          <a href="events.html" class="btn btn-primary">تصفح الفعاليات</a>
        </div>
      `;
      return;
    }

    const { doc, getDoc, runTransaction, serverTimestamp } = fb.firestoreFns;

    let event = null;
    try {
      const snap = await getDoc(doc(fb.db, 'events', eventId));
      if (snap.exists()) {
        event = { id: snap.id, ...snap.data() };
      }
    } catch (error) {
      try {
        fb.handleFirestoreError(error, fb.OperationType.GET, `events/${eventId}`);
      } catch {
        wrapper.innerHTML = '<div class="alert alert-error">تعذر تحميل بيانات الفعالية حالياً.</div>';
        return;
      }
    }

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

    const session = fb.getSession();
    if (!session || !session.emailVerified) {
      const targetRedirect = `register-event.html?id=${encodeURIComponent(event.id)}`;
      wrapper.innerHTML = `
        <div class="card form-card-narrow">
          <h2>سجّل دخولك أولاً لإتمام الحجز</h2>
          <p class="text-muted">
            التسجيل في فعالية <strong>${escapeHTML(event.name)}</strong> يتطلب حساباً موثقاً لحفظ حجزك ومتابعته من ملفك الشخصي.
          </p>
          <div id="gate-oauth-alert"></div>
          <div style="display:flex;flex-direction:column;gap:0.75rem;">
            <button type="button" id="gate-google-btn" class="btn btn-oauth btn-oauth-google">المتابعة السريعة بحساب Google</button>
            <a href="login.html?redirect=${encodeURIComponent(targetRedirect)}" class="btn btn-primary" style="text-align:center;">تسجيل الدخول بالبريد أو Apple</a>
            <a href="register.html" class="btn btn-outline" style="text-align:center;">إنشاء حساب جديد</a>
          </div>
        </div>
      `;

      const gateBtn = document.getElementById('gate-google-btn');
      const gateAlert = document.getElementById('gate-oauth-alert');
      if (gateBtn) {
        gateBtn.addEventListener('click', async () => {
          showAlert(gateAlert, '');
          try {
            const { GoogleAuthProvider, signInWithPopup } = fb.authFns;
            const provider = new GoogleAuthProvider();
            provider.setCustomParameters({ prompt: 'select_account' });
            const cred = await signInWithPopup(fb.auth, provider);
            await fb.syncProfileForVerifiedUser(cred.user, { authProvider: 'google' });
            const refreshed = await fb.refreshSession();
            setSessionCache(refreshed);
            renderNavbar();
            window.location.reload();
          } catch (err) {
            showAlert(gateAlert, err?.message || 'تعذر تسجيل الدخول عبر Google.', 'error');
          }
        });
      }
      return;
    }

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
    if (!nameInput.value) nameInput.value = session.name || '';
    if (!emailInput.value) emailInput.value = session.email || '';

    populateCollegeDepartmentSelects(
      collegeSelect,
      departmentSelect,
      session.college || '',
      session.department || ''
    );

    function refreshSeatsBadge(currentEvent) {
      const remaining = getRemainingSeats(currentEvent);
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

    refreshSeatsBadge(event);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      nameErr.textContent = '';
      emailErr.textContent = '';
      phoneErr.textContent = '';
      if (collegeErr) collegeErr.textContent = '';
      if (deptErr) deptErr.textContent = '';

      const studentName = nameInput.value.trim();
      const studentEmail = emailInput.value.trim().toLowerCase();
      const studentPhone = phoneInput.value.trim();
      const college = collegeSelect ? collegeSelect.value : '';
      const department = departmentSelect ? departmentSelect.value : '';
      const faculty = college && department ? `${college} — ${department}` : college;
      let valid = true;

      if (studentName.length < 3 || studentName.length > 120) {
        nameErr.textContent = 'يرجى إدخال اسم الطالب كاملاً (3 إلى 120 حرفاً).';
        valid = false;
      }
      if (!EMAIL_REGEX.test(studentEmail) || studentEmail.length > 160) {
        emailErr.textContent = 'صيغة البريد الإلكتروني غير صحيحة.';
        valid = false;
      }
      if (!/^[0-9+\-\s]{8,20}$/.test(studentPhone)) {
        phoneErr.textContent = 'يرجى إدخال رقم هاتف صحيح (8 إلى 20 رقماً).';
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

      submitBtn.disabled = true;

      const regDocId = `${event.id}_${session.uid}`;
      const regRef = doc(fb.db, 'registrations', regDocId);
      const evRef = doc(fb.db, 'events', event.id);

      try {
        await runTransaction(fb.db, async (tx) => {
          const existingReg = await tx.get(regRef);
          if (existingReg.exists()) {
            const err = new Error('ALREADY_REGISTERED');
            err.code = 'ALREADY_REGISTERED';
            throw err;
          }

          const evSnap = await tx.get(evRef);
          if (!evSnap.exists()) {
            const err = new Error('EVENT_NOT_FOUND');
            err.code = 'EVENT_NOT_FOUND';
            throw err;
          }

          const evData = evSnap.data();
          const currentCount = Number(evData.registeredCount) || 0;
          const maxAtt = Number(evData.maxAttendees) || 0;
          if (currentCount >= maxAtt) {
            const err = new Error('EVENT_FULL');
            err.code = 'EVENT_FULL';
            throw err;
          }

          tx.set(regRef, {
            eventId: event.id,
            eventName: String(evData.name || event.name).slice(0, 160),
            userId: session.uid,
            studentName: studentName.slice(0, 120),
            studentEmail: studentEmail.slice(0, 160),
            studentPhone: studentPhone.slice(0, 20),
            college: college.slice(0, 140),
            department: department.slice(0, 140),
            faculty: faculty.slice(0, 280),
            status: 'قيد المراجعة',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });

          tx.update(evRef, {
            registeredCount: currentCount + 1,
            updatedAt: serverTimestamp()
          });

          event = { ...event, registeredCount: currentCount + 1 };
        });

        refreshSeatsBadge(event);
        showAlert(
          alertBox,
          'تم تسجيلك في الفعالية بنجاح! يمكنك متابعة حالة التسجيل من ملفك الشخصي.',
          'success'
        );
      } catch (err) {
        if (err?.code === 'ALREADY_REGISTERED') {
          showAlert(alertBox, 'أنت مسجل مسبقاً في هذه الفعالية بهذا الحساب.', 'error');
        } else if (err?.code === 'EVENT_FULL') {
          refreshSeatsBadge({ ...event, registeredCount: event.maxAttendees });
          showAlert(alertBox, 'عذراً، اكتمل العدد في هذه الفعالية.', 'error');
        } else {
          try {
            fb.handleFirestoreError(err, fb.OperationType.WRITE, `registrations/${regDocId}`);
          } catch {
            showAlert(alertBox, 'تعذر إتمام التسجيل حالياً. يرجى المحاولة مجدداً.', 'error');
          }
        }
      } finally {
        refreshSeatsBadge(event);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const fb = await waitForClubFirebase();
      await Promise.all([
        initHomePage(fb),
        initEventsPage(fb),
        initEventDetailsPage(fb),
        initRegisterEventPage(fb)
      ]);
    } catch (err) {
      console.error('Events init error:', err);
    }
  });

  window.ClubEvents = {
    getRemainingSeats,
    getUpcomingEvents
  };
})();
