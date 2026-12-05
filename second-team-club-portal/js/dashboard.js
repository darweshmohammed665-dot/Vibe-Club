/**
 * dashboard.js — Comprehensive Admin Dashboard (stats, events manager, registrations, members/admins, news, messages) & add-event
 */
(function () {
  'use strict';

  const {
    escapeHTML,
    getDateMillis,
    formatDateArabic,
    waitForClubFirebase,
    showAlert
  } = window.ClubPortal;

  const { getUpcomingEvents } = window.ClubEvents;

  async function initDashboardPage(fb) {
    const statsContainer = document.getElementById('dashboard-stats');
    const tableContainer = document.getElementById('dashboard-registrations-table');
    if (!statsContainer || !tableContainer) return;

    const session = fb.getSession();
    if (!session || !session.emailVerified || !session.isAdmin) return;

    const {
      collection,
      doc,
      getDocs,
      getCountFromServer,
      setDoc,
      deleteDoc,
      runTransaction,
      query,
      orderBy,
      limit,
      serverTimestamp
    } = fb.firestoreFns;

    const adminBannerEl = document.getElementById('dashboard-admin-banner');
    const dbAlertEl = document.getElementById('dashboard-db-alert');
    const eventsTableEl = document.getElementById('dashboard-events-table');
    const membersTableEl = document.getElementById('dashboard-members-table');
    const membersAlertEl = document.getElementById('dashboard-members-alert');
    const regSearchInput = document.getElementById('dashboard-reg-search');
    const refreshBtn = document.getElementById('dashboard-refresh-btn');

    let cachedEvents = [];
    let cachedRegistrations = [];
    let cachedUsers = [];
    let cachedAdminIds = new Set();
    let cachedMembersCount = 0;
    let regFilterStatus = 'الكل';
    let dbUnavailable = false;

    function renderAdminBanner() {
      if (!adminBannerEl) return;
      const initial = (session.name || 'م').trim().charAt(0).toUpperCase();
      const avatarHTML = session.photoURL
        ? `<img src="${escapeHTML(session.photoURL)}" alt="${escapeHTML(session.name)}" referrerpolicy="no-referrer" />`
        : escapeHTML(initial);

      adminBannerEl.innerHTML = `
        <div class="admin-hero-bar">
          <div class="admin-identity">
            <div class="admin-avatar">${avatarHTML}</div>
            <div>
              <h2>مرحباً، ${escapeHTML(session.name)}</h2>
              <p>
                <span>${escapeHTML(session.email)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span class="badge-important" style="margin-inline-start:0.25rem;">مشرف النادي</span>
              </p>
            </div>
          </div>
          <div class="admin-hero-actions">
            <a href="profile.html" class="btn btn-sm btn-outline-light">ملفي الشخصي</a>
            <a href="events.html" class="btn btn-sm btn-outline-light">عرض الفعاليات للطلبة</a>
          </div>
        </div>
      `;
    }

    function renderDbNotice() {
      if (!dbAlertEl) return;
      if (!dbUnavailable) {
        dbAlertEl.innerHTML = '';
        return;
      }
      const projectId = fb.firebaseConfig?.projectId || 'vibe-club-aad53';
      dbAlertEl.innerHTML = `
        <div class="alert alert-error" role="alert" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
          <span>
            حسابك مسجل بنجاح كمشرف، ولكن تعذر الوصول إلى قاعدة بيانات Firestore في المشروع
            (<strong>${escapeHTML(projectId)}</strong>). تأكد من إنشاء قاعدة البيانات باسم <code>(default)</code> ونشر قواعد الأمان في Firebase Console.
          </span>
          <a href="https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-action">
            فتح Firestore في Firebase
          </a>
        </div>
      `;
    }

    async function loadDashboardData() {
      dbUnavailable = false;
      statsContainer.innerHTML = '<p class="text-muted">جاري تحميل الإحصاءات...</p>';

      if (!fb.getDbStatus().reachable) {
        dbUnavailable = true;
        cachedMembersCount = 0;
        cachedEvents = [];
        cachedRegistrations = [];
        cachedUsers = [];
        cachedAdminIds = new Set();
        renderDbNotice();
        return;
      }

      const [countRes, evRes, regRes, usersRes, adminsRes] = await Promise.all([
        getCountFromServer(collection(fb.db, 'members_public'))
          .then((snap) => snap.data().count || 0)
          .catch((error) => {
            dbUnavailable = true;
            try {
              fb.handleFirestoreError(error, fb.OperationType.LIST, 'members_public');
            } catch {
              return 0;
            }
            return 0;
          }),
        getDocs(query(collection(fb.db, 'events'), limit(100)))
          .then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
          .catch((error) => {
            dbUnavailable = true;
            try {
              fb.handleFirestoreError(error, fb.OperationType.LIST, 'events');
            } catch {
              return [];
            }
            return [];
          }),
        getDocs(query(collection(fb.db, 'registrations'), orderBy('createdAt', 'desc'), limit(100)))
          .then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
          .catch((error) => {
            dbUnavailable = true;
            try {
              fb.handleFirestoreError(error, fb.OperationType.LIST, 'registrations');
            } catch {
              return [];
            }
            return [];
          }),
        getDocs(query(collection(fb.db, 'users'), limit(100)))
          .then((snap) =>
            snap.docs
              .map((d) => ({ id: d.id, ...d.data() }))
              .sort((a, b) => getDateMillis(b.createdAt) - getDateMillis(a.createdAt))
          )
          .catch((error) => {
            try {
              fb.handleFirestoreError(error, fb.OperationType.LIST, 'users');
            } catch {
              return [];
            }
            return [];
          }),
        getDocs(query(collection(fb.db, 'admins'), limit(50)))
          .then((snap) => new Set(snap.docs.map((d) => d.id)))
          .catch(() => new Set())
      ]);

      cachedMembersCount = countRes;
      cachedEvents = evRes;
      cachedRegistrations = regRes;
      cachedUsers = usersRes;
      cachedAdminIds = adminsRes;

      renderDbNotice();
    }

    function renderStats() {
      const upcoming = getUpcomingEvents(cachedEvents);
      const upcomingCount = upcoming.length;
      const pendingCount = cachedRegistrations.filter((r) => r.status === 'قيد المراجعة').length;
      const activeRegistrations = cachedRegistrations.filter((r) => r.status !== 'مرفوض').length;
      const nearestEvent = upcoming[0] || null;

      statsContainer.innerHTML = `
        <article class="card stat-card">
          <span class="stat-label">إجمالي الأعضاء</span>
          <span class="stat-value">${cachedMembersCount || cachedUsers.length}</span>
          <span class="stat-sub">حساب مسجل في البوابة</span>
        </article>
        <article class="card stat-card">
          <span class="stat-label">الفعاليات القادمة</span>
          <span class="stat-value">${upcomingCount}</span>
          <span class="stat-sub">من أصل ${cachedEvents.length} فعالية منشورة</span>
        </article>
        <article class="card stat-card">
          <span class="stat-label">التسجيلات النشطة</span>
          <span class="stat-value">${activeRegistrations}</span>
          <span class="stat-sub">${pendingCount} طلب بانتظار المراجعة</span>
        </article>
        <article class="card stat-card">
          <span class="stat-label">أقرب فعالية قادمة</span>
          ${
            nearestEvent
              ? `<span class="stat-value-sm">${escapeHTML(nearestEvent.name)}</span>
                 <span class="stat-sub tabular-nums">${formatDateArabic(nearestEvent.date, false)} · ${Number(nearestEvent.registeredCount) || 0}/${Number(nearestEvent.maxAttendees) || 0} مقعد</span>`
              : `<span class="stat-value-sm text-muted">لا توجد فعاليات قادمة</span>
                 <span class="stat-sub">أضف فعالية لتظهر هنا</span>`
          }
        </article>
      `;
    }

    function renderRegistrationsTable() {
      const queryText = regSearchInput ? regSearchInput.value.trim().toLowerCase() : '';
      const filtered = cachedRegistrations.filter((reg) => {
        const matchesStatus = regFilterStatus === 'الكل' || reg.status === regFilterStatus;
        const ev = cachedEvents.find((item) => item.id === reg.eventId);
        const evTitle = (ev ? ev.name : reg.eventName || '').toLowerCase();
        const matchesSearch =
          !queryText ||
          (reg.studentName || '').toLowerCase().includes(queryText) ||
          (reg.studentEmail || '').toLowerCase().includes(queryText) ||
          evTitle.includes(queryText);
        return matchesStatus && matchesSearch;
      });

      if (cachedRegistrations.length === 0) {
        tableContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد تسجيلات بعد</h3>
            <p>عند تسجيل الطلبة في الفعاليات ستظهر طلباتهم هنا للمراجعة والاعتماد.</p>
          </div>
        `;
        return;
      }

      if (filtered.length === 0) {
        tableContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد طلبات مطابقة للتصفية</h3>
            <p>جرب تغيير حالة الطلب أو عبارة البحث.</p>
          </div>
        `;
        return;
      }

      const sorted = [...filtered].sort(
        (a, b) => getDateMillis(b.createdAt) - getDateMillis(a.createdAt)
      );

      const rowsHTML = sorted
        .map((reg) => {
          const ev = cachedEvents.find((item) => item.id === reg.eventId);
          const statusClass =
            reg.status === 'مقبول'
              ? 'badge-purple'
              : reg.status === 'مرفوض'
                ? 'badge-important'
                : 'badge-neutral';

          return `
            <tr>
              <td>${escapeHTML(reg.studentName)}</td>
              <td>${escapeHTML(reg.studentEmail)}</td>
              <td class="tabular-nums">${escapeHTML(reg.studentPhone)}</td>
              <td>${escapeHTML(reg.faculty)}</td>
              <td>${escapeHTML(ev ? ev.name : reg.eventName)}</td>
              <td><span class="${statusClass}">${escapeHTML(reg.status)}</span></td>
              <td>
                <div class="table-actions">
                  <button
                    type="button"
                    class="btn btn-sm btn-primary reg-action-btn"
                    data-id="${escapeHTML(reg.id)}"
                    data-status="مقبول"
                    ${reg.status === 'مقبول' ? 'disabled' : ''}
                  >قبول</button>
                  <button
                    type="button"
                    class="btn btn-sm btn-danger-outline reg-action-btn"
                    data-id="${escapeHTML(reg.id)}"
                    data-status="مرفوض"
                    ${reg.status === 'مرفوض' ? 'disabled' : ''}
                  >رفض</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');

      tableContainer.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>اسم الطالب</th>
                <th>البريد الإلكتروني</th>
                <th>الهاتف</th>
                <th>الكلية / القسم</th>
                <th>الفعالية</th>
                <th>الحالة</th>
                <th>الإجراء</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHTML}
            </tbody>
          </table>
        </div>
      `;

      tableContainer.querySelectorAll('.reg-action-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const regId = btn.getAttribute('data-id');
          const nextStatus = btn.getAttribute('data-status');
          if (!regId || !nextStatus) return;

          btn.disabled = true;
          try {
            await runTransaction(fb.db, async (tx) => {
              const regRef = doc(fb.db, 'registrations', regId);
              const regSnap = await tx.get(regRef);
              if (!regSnap.exists()) return;
              const regData = regSnap.data();
              const prevStatus = regData.status;

              if (prevStatus === nextStatus) return;

              if (regData.eventId) {
                const evRef = doc(fb.db, 'events', regData.eventId);
                const evSnap = await tx.get(evRef);
                if (evSnap.exists()) {
                  const evData = evSnap.data();
                  const currentCount = Number(evData.registeredCount) || 0;
                  const maxAtt = Number(evData.maxAttendees) || 0;

                  if (prevStatus === 'مرفوض' && nextStatus !== 'مرفوض') {
                    if (currentCount >= maxAtt) {
                      throw new Error('CAPACITY_FULL');
                    }
                    tx.update(evRef, {
                      registeredCount: Math.min(maxAtt, currentCount + 1),
                      updatedAt: serverTimestamp()
                    });
                  } else if (prevStatus !== 'مرفوض' && nextStatus === 'مرفوض') {
                    tx.update(evRef, {
                      registeredCount: Math.max(0, currentCount - 1),
                      updatedAt: serverTimestamp()
                    });
                  }
                }
              }

              tx.update(regRef, {
                status: nextStatus,
                updatedAt: serverTimestamp()
              });
            });

            await refreshAll();
          } catch (error) {
            btn.disabled = false;
            if (error?.message === 'CAPACITY_FULL') {
              showAlert(dbAlertEl, 'لا توجد مقاعد متاحة في الفعالية لإعادة قبول هذا الطلب.', 'error');
              return;
            }
            fb.handleFirestoreError(error, fb.OperationType.UPDATE, `registrations/${regId}`);
          }
        });
      });
    }

    function renderEventsManagerTable() {
      if (!eventsTableEl) return;
      if (cachedEvents.length === 0) {
        eventsTableEl.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد فعاليات منشورة بعد</h3>
            <p>ابدأ بإضافة أول فعالية ليتمكن الطلبة من تصفحها وحجز مقاعدهم.</p>
            <a href="add-event.html" class="btn btn-action">+ إضافة فعالية جديدة</a>
          </div>
        `;
        return;
      }

      const sorted = [...cachedEvents].sort(
        (a, b) => getDateMillis(a.date) - getDateMillis(b.date)
      );

      const rowsHTML = sorted
        .map((ev) => {
          const max = Math.max(1, Number(ev.maxAttendees) || 1);
          const regCount = Math.max(0, Number(ev.registeredCount) || 0);
          const pct = Math.min(100, Math.round((regCount / max) * 100));
          const isFull = regCount >= max;

          return `
            <tr>
              <td><strong>${escapeHTML(ev.name)}</strong></td>
              <td><span class="badge-purple">${escapeHTML(ev.type)}</span></td>
              <td class="tabular-nums">${formatDateArabic(ev.date)}</td>
              <td>${escapeHTML(ev.location)}</td>
              <td>
                <div class="tabular-nums" style="font-weight:700;font-size:0.86rem;">
                  ${regCount} / ${max} (${pct}%)
                </div>
                <div class="progress-track">
                  <div class="progress-fill ${isFull ? 'full' : ''}" style="width:${pct}%;"></div>
                </div>
              </td>
              <td>
                <div class="table-actions">
                  <a href="event-details.html?id=${encodeURIComponent(ev.id)}" class="btn btn-sm btn-outline">عرض</a>
                  <button type="button" class="btn btn-sm btn-danger-outline delete-event-btn" data-event-id="${escapeHTML(ev.id)}">حذف</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');

      eventsTableEl.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الفعالية</th>
                <th>النوع</th>
                <th>الموعد</th>
                <th>المكان</th>
                <th>نسبة الإشغال</th>
                <th>الإجراء</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHTML}
            </tbody>
          </table>
        </div>
      `;

      eventsTableEl.querySelectorAll('.delete-event-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const evId = btn.getAttribute('data-event-id');
          if (!evId) return;
          btn.disabled = true;
          try {
            await deleteDoc(doc(fb.db, 'events', evId));
            await refreshAll();
          } catch (error) {
            btn.disabled = false;
            fb.handleFirestoreError(error, fb.OperationType.DELETE, `events/${evId}`);
          }
        });
      });
    }

    function renderMembersManagerTable() {
      if (!membersTableEl) return;
      if (cachedUsers.length === 0) {
        membersTableEl.innerHTML = `
          <div class="empty-state">
            <h3>لا يوجد أعضاء مسجلون بعد</h3>
            <p>سيظهر الأعضاء والطلبة هنا بمجرد تسجيلهم في البوابة.</p>
          </div>
        `;
        return;
      }

      const rowsHTML = cachedUsers
        .map((u) => {
          const isTargetRootAdmin =
            u.email && u.email.toLowerCase() === fb.BOOTSTRAPPED_ADMIN_EMAIL;
          const isTargetAdmin = isTargetRootAdmin || cachedAdminIds.has(u.id);
          const isSelf = u.id === session.uid;

          return `
            <tr>
              <td><strong>${escapeHTML(u.name)}</strong></td>
              <td>${escapeHTML(u.email)}</td>
              <td>${escapeHTML(u.accountType)}</td>
              <td>${escapeHTML(u.faculty || u.college || '—')}</td>
              <td>
                ${
                  isTargetAdmin
                    ? '<span class="badge-important">مشرف</span>'
                    : '<span class="badge-neutral">عضو</span>'
                }
              </td>
              <td>
                <div class="table-actions">
                  ${
                    isTargetRootAdmin || isSelf
                      ? '<span class="text-muted" style="font-size:0.84rem;">مشرف أساسي</span>'
                      : isTargetAdmin
                        ? `<button type="button" class="btn btn-sm btn-danger-outline toggle-admin-btn" data-uid="${escapeHTML(u.id)}" data-action="revoke">سحب الإشراف</button>`
                        : `<button type="button" class="btn btn-sm btn-primary toggle-admin-btn" data-uid="${escapeHTML(u.id)}" data-action="grant">ترقية لمشرف</button>`
                  }
                </div>
              </td>
            </tr>
          `;
        })
        .join('');

      membersTableEl.innerHTML = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>الاسم</th>
                <th>البريد الإلكتروني</th>
                <th>نوع الحساب</th>
                <th>الكلية / القسم</th>
                <th>الدور</th>
                <th>إدارة الصلاحية</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHTML}
            </tbody>
          </table>
        </div>
      `;

      membersTableEl.querySelectorAll('.toggle-admin-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const targetUid = btn.getAttribute('data-uid');
          const action = btn.getAttribute('data-action');
          if (!targetUid || !action) return;
          btn.disabled = true;
          showAlert(membersAlertEl, '');

          try {
            const adminRef = doc(fb.db, 'admins', targetUid);
            if (action === 'grant') {
              await setDoc(adminRef, {
                uid: targetUid,
                grantedBy: session.uid,
                createdAt: serverTimestamp()
              });
              showAlert(membersAlertEl, 'تمت ترقية العضو إلى مشرف بنجاح.', 'success');
            } else {
              await deleteDoc(adminRef);
              showAlert(membersAlertEl, 'تم سحب صلاحية الإشراف بنجاح.', 'success');
            }
            await refreshAll();
          } catch (error) {
            btn.disabled = false;
            try {
              fb.handleFirestoreError(
                error,
                action === 'grant' ? fb.OperationType.CREATE : fb.OperationType.DELETE,
                `admins/${targetUid}`
              );
            } catch {
              showAlert(membersAlertEl, 'تعذر تعديل الصلاحية حالياً.', 'error');
            }
          }
        });
      });
    }

    function initNewsManager() {
      const newsForm = document.getElementById('dashboard-news-form');
      const newsListEl = document.getElementById('dashboard-news-list');
      const newsAlert = document.getElementById('dashboard-news-alert');
      if (!newsForm || !newsListEl) return;

      const titleInput = document.getElementById('news-title');
      const contentInput = document.getElementById('news-content');

      async function renderAdminNews() {
        if (dbUnavailable || !fb.getDbStatus().reachable) {
          newsListEl.innerHTML = '<p class="text-muted">لا توجد أخبار منشورة حالياً.</p>';
          return;
        }
        newsListEl.innerHTML = '<p class="text-muted">جاري تحميل الأخبار...</p>';
        let news = [];
        try {
          const snap = await getDocs(
            query(collection(fb.db, 'news'), orderBy('createdAt', 'desc'), limit(30))
          );
          news = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch (error) {
          try {
            fb.handleFirestoreError(error, fb.OperationType.LIST, 'news');
          } catch {
            newsListEl.innerHTML = '<p class="text-muted">تعذر تحميل الأخبار حالياً.</p>';
            return;
          }
        }

        if (news.length === 0) {
          newsListEl.innerHTML = '<p class="text-muted">لا توجد أخبار منشورة حالياً.</p>';
          return;
        }

        newsListEl.innerHTML = news
          .map(
            (n) => `
              <div class="card" style="padding:1rem;margin-bottom:0.75rem;flex-direction:row;align-items:center;justify-content:space-between;gap:1rem;">
                <div>
                  <strong>${escapeHTML(n.title)}</strong>
                  <p class="text-muted" style="font-size:0.86rem;">${formatDateArabic(n.createdAt, false)}</p>
                </div>
                <button type="button" class="btn btn-sm btn-danger-outline delete-news-btn" data-news-id="${escapeHTML(n.id)}">حذف</button>
              </div>
            `
          )
          .join('');

        newsListEl.querySelectorAll('.delete-news-btn').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-news-id');
            if (!id) return;
            btn.disabled = true;
            try {
              await deleteDoc(doc(fb.db, 'news', id));
              await renderAdminNews();
            } catch (error) {
              btn.disabled = false;
              fb.handleFirestoreError(error, fb.OperationType.DELETE, `news/${id}`);
            }
          });
        });
      }

      newsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        showAlert(newsAlert, '');
        const title = titleInput.value.trim();
        const content = contentInput.value.trim();
        if (title.length < 3 || title.length > 180 || content.length < 6 || content.length > 2500) {
          showAlert(newsAlert, 'يرجى إدخال عنوان (3-180 حرفاً) ومحتوى واضح (6-2500 حرف) للخبر.', 'error');
          return;
        }

        const submitBtn = newsForm.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;

        try {
          const newsRef = doc(collection(fb.db, 'news'));
          await setDoc(newsRef, {
            title,
            content,
            authorId: session.uid,
            createdAt: serverTimestamp()
          });
          newsForm.reset();
          showAlert(newsAlert, 'تم نشر الخبر في الصفحة الرئيسية.', 'success');
          await renderAdminNews();
        } catch (error) {
          try {
            fb.handleFirestoreError(error, fb.OperationType.CREATE, 'news');
          } catch {
            showAlert(newsAlert, 'تعذر نشر الخبر حالياً.', 'error');
          }
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });

      renderAdminNews();
    }

    async function initContactMessagesPanel() {
      const msgListEl = document.getElementById('dashboard-messages-list');
      if (!msgListEl) return;

      if (dbUnavailable || !fb.getDbStatus().reachable) {
        msgListEl.innerHTML = '<p class="text-muted">لا توجد رسائل تواصل واردة حتى الآن.</p>';
        return;
      }

      msgListEl.innerHTML = '<p class="text-muted">جاري تحميل الرسائل الواردة...</p>';
      let msgs = [];
      try {
        const snap = await getDocs(
          query(collection(fb.db, 'contact_messages'), orderBy('createdAt', 'desc'), limit(30))
        );
        msgs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.LIST, 'contact_messages');
        } catch {
          msgListEl.innerHTML = '<p class="text-muted">تعذر تحميل الرسائل حالياً.</p>';
          return;
        }
      }

      if (msgs.length === 0) {
        msgListEl.innerHTML = '<p class="text-muted">لا توجد رسائل تواصل واردة حتى الآن.</p>';
        return;
      }

      msgListEl.innerHTML = msgs
        .map(
          (m) => `
            <div class="card" style="padding:1rem;margin-bottom:0.75rem;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:1rem;">
                <div>
                  <strong>${escapeHTML(m.name)}</strong>
                  <span class="text-muted" style="font-size:0.86rem;margin-inline-start:0.5rem;">${escapeHTML(m.email)}</span>
                </div>
                <button type="button" class="btn btn-sm btn-danger-outline delete-msg-btn" data-msg-id="${escapeHTML(m.id)}">حذف</button>
              </div>
              <p class="text-muted" style="margin-top:0.5rem;">${escapeHTML(m.message)}</p>
              <p class="text-muted" style="font-size:0.8rem;margin-top:0.25rem;">${formatDateArabic(m.createdAt)}</p>
            </div>
          `
        )
        .join('');

      msgListEl.querySelectorAll('.delete-msg-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-msg-id');
          if (!id) return;
          btn.disabled = true;
          try {
            await deleteDoc(doc(fb.db, 'contact_messages', id));
            await initContactMessagesPanel();
          } catch (error) {
            btn.disabled = false;
            fb.handleFirestoreError(error, fb.OperationType.DELETE, `contact_messages/${id}`);
          }
        });
      });
    }

    async function refreshAll() {
      await loadDashboardData();
      renderStats();
      renderRegistrationsTable();
      renderEventsManagerTable();
      renderMembersManagerTable();
    }

    // Wire Dashboard Tabs
    document.querySelectorAll('[data-dash-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const target = tabBtn.getAttribute('data-dash-tab');
        document.querySelectorAll('[data-dash-tab]').forEach((b) => b.classList.remove('active'));
        tabBtn.classList.add('active');
        document.querySelectorAll('.dash-panel').forEach((panel) => panel.classList.remove('active'));
        const activePanel = document.getElementById(`panel-${target}`);
        if (activePanel) activePanel.classList.add('active');
      });
    });

    // Wire Registration Status Filters & Search
    document.querySelectorAll('[data-reg-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-reg-filter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        regFilterStatus = btn.getAttribute('data-reg-filter') || 'الكل';
        renderRegistrationsTable();
      });
    });

    if (regSearchInput) {
      regSearchInput.addEventListener('input', renderRegistrationsTable);
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', refreshAll);
    }

    renderAdminBanner();
    await refreshAll();
    initNewsManager();
    await initContactMessagesPanel();
  }

  function compressImageToDataURL(file, maxWidth = 840, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('فشل قراءة الصورة'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
        img.onload = () => {
          const scale = img.width > maxWidth ? maxWidth / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(reader.result);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          let out = canvas.toDataURL('image/jpeg', quality);
          if (out.length > 620000) {
            out = canvas.toDataURL('image/jpeg', 0.45);
          }
          resolve(out);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function initAddEventPage(fb) {
    const form = document.getElementById('add-event-form');
    if (!form) return;

    const session = fb.getSession();
    if (!session || !session.emailVerified || !session.isAdmin) return;

    const alertBox = document.getElementById('add-event-alert');
    const nameInput = document.getElementById('event-name');
    const descInput = document.getElementById('event-description');
    const typeSelect = document.getElementById('event-type');
    const dateInput = document.getElementById('event-date');
    const locationInput = document.getElementById('event-location');
    const maxInput = document.getElementById('event-max-attendees');
    const imageInput = document.getElementById('event-image');
    const previewBox = document.getElementById('event-image-preview');

    const nameErr = document.getElementById('event-name-error');
    const descErr = document.getElementById('event-description-error');
    const dateErr = document.getElementById('event-date-error');
    const locErr = document.getElementById('event-location-error');
    const maxErr = document.getElementById('event-max-error');

    let uploadedImageDataUrl = '';

    if (imageInput && previewBox) {
      imageInput.addEventListener('change', async () => {
        const file = imageInput.files && imageInput.files[0];
        if (!file) {
          uploadedImageDataUrl = '';
          previewBox.innerHTML = '<span>معاينة الصورة ستظهر هنا فور اختيارها</span>';
          return;
        }
        try {
          const compressed = await compressImageToDataURL(file);
          if (compressed.length > 650000) {
            uploadedImageDataUrl = '';
            previewBox.innerHTML = '<span>حجم الصورة كبير جداً بعد الضغط، يرجى اختيار صورة أصغر</span>';
            return;
          }
          uploadedImageDataUrl = compressed;
          previewBox.innerHTML = `<img src="${uploadedImageDataUrl}" alt="معاينة صورة الفعالية" />`;
        } catch {
          uploadedImageDataUrl = '';
          previewBox.innerHTML = '<span>تعذر معاينة الصورة المختارة</span>';
        }
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      nameErr.textContent = '';
      descErr.textContent = '';
      dateErr.textContent = '';
      locErr.textContent = '';
      maxErr.textContent = '';

      const name = nameInput.value.trim();
      const description = descInput.value.trim();
      const type = typeSelect.value;
      const date = dateInput.value;
      const location = locationInput.value.trim();
      const maxAttendees = Number(maxInput.value);

      let valid = true;

      if (name.length < 3 || name.length > 160) {
        nameErr.textContent = 'يرجى إدخال اسم الفعالية (بين 3 و160 حرفاً).';
        valid = false;
      }
      if (description.length < 10 || description.length > 3000) {
        descErr.textContent = 'يرجى كتابة وصف واضح للفعالية (بين 10 و3000 حرف).';
        valid = false;
      }
      if (!date || Number.isNaN(new Date(date).getTime()) || date.length > 40) {
        dateErr.textContent = 'يرجى تحديد تاريخ ووقت صحيحين.';
        valid = false;
      }
      if (location.length < 2 || location.length > 180) {
        locErr.textContent = 'يرجى تحديد مكان الفعالية (بين 2 و180 حرفاً).';
        valid = false;
      }
      if (!Number.isInteger(maxAttendees) || maxAttendees < 1 || maxAttendees > 10000) {
        maxErr.textContent = 'يجب أن يكون الحد الأقصى للحضور رقماً صحيحاً بين 1 و10000.';
        valid = false;
      }
      if (!valid) return;

      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      const { collection, doc, setDoc, serverTimestamp } = fb.firestoreFns;
      const payload = {
        name,
        description,
        type,
        date,
        location,
        maxAttendees,
        registeredCount: 0,
        createdBy: session.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (uploadedImageDataUrl) {
        payload.image = uploadedImageDataUrl;
      }

      try {
        const evRef = doc(collection(fb.db, 'events'));
        await setDoc(evRef, payload);

        form.reset();
        uploadedImageDataUrl = '';
        if (previewBox) {
          previewBox.innerHTML = '<span>معاينة الصورة ستظهر هنا فور اختيارها</span>';
        }
        showAlert(alertBox, 'تمت إضافة الفعالية بنجاح ونشرها في صفحة الفعاليات!', 'success');
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.CREATE, 'events');
        } catch {
          showAlert(alertBox, 'تعذر حفظ الفعالية في قاعدة البيانات. تحقق من تفعيل Firestore وصلاحيات المشرف.', 'error');
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const fb = await waitForClubFirebase();
      await initDashboardPage(fb);
      initAddEventPage(fb);
    } catch (err) {
      console.error('Dashboard init error:', err);
    }
  });
})();
