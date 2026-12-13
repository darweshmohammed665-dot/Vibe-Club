/**
 * dashboard.js — Enterprise SaaS Club Admin Workspace (Overview Analytics, Bulk Queue, Inline Editors, CSV Export, RBAC) & Add Event
 */
(function () {
  'use strict';

  const {
    TECH_UNIVERSITY_COLLEGES,
    escapeHTML,
    getDateMillis,
    formatDateArabic,
    waitForClubFirebase,
    showAlert
  } = window.ClubPortal;

  const { getUpcomingEvents } = window.ClubEvents;

  const SECTION_META = {
    overview: { title: 'نظرة عامة والتحليلات', crumb: 'لوحة الإدارة / نظرة عامة والتحليلات' },
    registrations: { title: 'إدارة طلبات التسجيل', crumb: 'لوحة الإدارة / طلبات التسجيل' },
    events: { title: 'إدارة الفعاليات والسعة', crumb: 'لوحة الإدارة / إدارة الفعاليات' },
    members: { title: 'الأعضاء وإدارة الصلاحيات', crumb: 'لوحة الإدارة / الأعضاء والصلاحيات' },
    news: { title: 'الأخبار والإعلانات', crumb: 'لوحة الإدارة / الأخبار والإعلانات' },
    messages: { title: 'صندوق رسائل التواصل', crumb: 'لوحة الإدارة / رسائل التواصل' }
  };

  function toDatetimeLocalValue(rawDate) {
    if (!rawDate) return '';
    if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(rawDate)) {
      return rawDate.slice(0, 16);
    }
    const d = new Date(getDateMillis(rawDate));
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function downloadCSV(filename, headers, rows) {
    const escapeCell = (val) => {
      const str = String(val ?? '').replace(/"/g, '""');
      return `"${str}"`;
    };
    const lines = [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))];
    const csvContent = '\uFEFF' + lines.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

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
      updateDoc,
      deleteDoc,
      runTransaction,
      query,
      orderBy,
      limit,
      serverTimestamp
    } = fb.firestoreFns;

    const sidebarProfileEl = document.getElementById('dash-sidebar-profile');
    const breadcrumbEl = document.getElementById('dash-breadcrumb');
    const sectionHeadingEl = document.getElementById('dash-section-heading');
    const dbAlertEl = document.getElementById('dashboard-db-alert');
    const exportCsvBtn = document.getElementById('dash-export-csv-btn');
    const refreshBtn = document.getElementById('dashboard-refresh-btn');

    const chartCategoriesEl = document.getElementById('dash-chart-categories');
    const chartStatusEl = document.getElementById('dash-chart-status');
    const chartCollegesEl = document.getElementById('dash-chart-colleges');
    const pendingQueueEl = document.getElementById('dash-pending-queue');

    const regEventFilterEl = document.getElementById('dashboard-reg-event-filter');
    const regSortEl = document.getElementById('dashboard-reg-sort');
    const regSearchInput = document.getElementById('dashboard-reg-search');
    const bulkBarEl = document.getElementById('dashboard-bulk-bar');

    const eventsTableEl = document.getElementById('dashboard-events-table');
    const eventsSearchInput = document.getElementById('dashboard-events-search');

    const membersCollegeEl = document.getElementById('dashboard-members-college');
    const membersSearchInput = document.getElementById('dashboard-members-search');
    const membersExportBtn = document.getElementById('dashboard-members-export-btn');
    const membersAlertEl = document.getElementById('dashboard-members-alert');
    const membersTableEl = document.getElementById('dashboard-members-table');

    const newsForm = document.getElementById('dashboard-news-form');
    const newsAlert = document.getElementById('dashboard-news-alert');
    const newsSearchInput = document.getElementById('dashboard-news-search');
    const newsListEl = document.getElementById('dashboard-news-list');

    const msgSearchInput = document.getElementById('dashboard-messages-search');
    const msgListEl = document.getElementById('dashboard-messages-list');

    const inspectorBackdrop = document.getElementById('dash-inspector-backdrop');
    const inspectorModal = document.getElementById('dash-inspector-modal');
    const inspectorTitle = document.getElementById('dash-inspector-title');
    const inspectorBody = document.getElementById('dash-inspector-body');
    const inspectorCloseBtn = document.getElementById('dash-inspector-close');

    let cachedEvents = [];
    let cachedRegistrations = [];
    let cachedUsers = [];
    let cachedNews = [];
    let cachedMessages = [];
    let cachedAdminIds = new Set();
    let cachedMembersCount = 0;

    let activeTab = 'overview';
    let regFilterStatus = 'الكل';
    let regFilterEventId = 'الكل';
    let regSortMode = 'newest';
    let evFilterMode = 'الكل';
    let memberRoleFilter = 'الكل';
    let selectedRegIds = new Set();
    let dbUnavailable = false;

    function openInspector(title, htmlContent) {
      if (!inspectorModal || !inspectorBackdrop || !inspectorBody) return;
      if (inspectorTitle) inspectorTitle.textContent = title;
      inspectorBody.innerHTML = htmlContent;
      inspectorModal.classList.add('open');
      inspectorBackdrop.classList.add('open');
    }

    function closeInspector() {
      if (inspectorModal) inspectorModal.classList.remove('open');
      if (inspectorBackdrop) inspectorBackdrop.classList.remove('open');
    }

    if (inspectorCloseBtn) inspectorCloseBtn.addEventListener('click', closeInspector);
    if (inspectorBackdrop) inspectorBackdrop.addEventListener('click', closeInspector);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeInspector();
    });

    function switchTab(target) {
      if (!SECTION_META[target]) return;
      activeTab = target;
      document.querySelectorAll('[data-dash-tab]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-dash-tab') === target);
      });
      document.querySelectorAll('.dash-panel').forEach((panel) => {
        panel.classList.toggle('active', panel.id === `panel-${target}`);
      });
      if (breadcrumbEl) breadcrumbEl.textContent = SECTION_META[target].crumb;
      if (sectionHeadingEl) sectionHeadingEl.textContent = SECTION_META[target].title;
    }

    function renderSidebarProfile() {
      if (!sidebarProfileEl) return;
      const initial = (session.name || 'م').trim().charAt(0).toUpperCase();
      const avatarHTML = session.photoURL
        ? `<img src="${escapeHTML(session.photoURL)}" alt="${escapeHTML(session.name)}" referrerpolicy="no-referrer" />`
        : escapeHTML(initial);

      sidebarProfileEl.innerHTML = `
        <div class="admin-avatar">${avatarHTML}</div>
        <div style="min-width:0;">
          <h2>${escapeHTML(session.name)}</h2>
          <p>${escapeHTML(session.email)}</p>
        </div>
      `;
    }

    function updateNavBadges() {
      const setCount = (id, count) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(count);
      };
      setCount('nav-count-regs', cachedRegistrations.length);
      setCount('nav-count-events', cachedEvents.length);
      setCount('nav-count-members', cachedMembersCount || cachedUsers.length);
      setCount('nav-count-news', cachedNews.length);
      setCount('nav-count-msgs', cachedMessages.length);
    }

    function renderDbNotice() {
      if (!dbAlertEl) return;
      const status = fb.getDbStatus();
      const projectId = fb.firebaseConfig?.projectId || 'vibe-club-aad53';
      if (status.adminRulePending) {
        dbAlertEl.innerHTML = `
          <div class="alert alert-error" role="alert" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
            <span>
              حسابك مسجل كمشرف في الموقع، لكن قواعد الأمان المنشورة في Firebase Console لم تتحدث بعد لاعتماد البريد
              (<strong>${escapeHTML(session.email || '')}</strong>). انشر أحدث ملف <code>firestore.rules</code> في Firebase Console لتتمكن من الحفظ والتعديل.
            </span>
            <a href="https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/rules" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-action">
              تحديث Rules في Firebase
            </a>
          </div>
        `;
        return;
      }
      if (!dbUnavailable) {
        dbAlertEl.innerHTML = '';
        return;
      }
      dbAlertEl.innerHTML = `
        <div class="alert alert-error" role="alert" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
          <span>
            حسابك مسجل بنجاح كمشرف، ولكن تعذر الوصول إلى قاعدة بيانات Firestore في المشروع
            (<strong>${escapeHTML(projectId)}</strong>). أنشئ قاعدة البيانات باسم <code>(default)</code> وانشر قواعد الأمان في Firebase Console.
          </span>
          <a href="https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/rules" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-action">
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
        cachedNews = [];
        cachedMessages = [];
        cachedAdminIds = new Set();
        renderDbNotice();
        return;
      }

      const [countRes, evRes, regRes, usersRes, adminsRes, newsRes, msgsRes] = await Promise.all([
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
        getDocs(query(collection(fb.db, 'registrations'), orderBy('createdAt', 'desc'), limit(150)))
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
        getDocs(query(collection(fb.db, 'users'), limit(150)))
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
          .catch(() => new Set()),
        getDocs(query(collection(fb.db, 'news'), orderBy('createdAt', 'desc'), limit(50)))
          .then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
          .catch((error) => {
            try {
              fb.handleFirestoreError(error, fb.OperationType.LIST, 'news');
            } catch {
              return [];
            }
            return [];
          }),
        getDocs(query(collection(fb.db, 'contact_messages'), orderBy('createdAt', 'desc'), limit(50)))
          .then((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() })))
          .catch((error) => {
            try {
              fb.handleFirestoreError(error, fb.OperationType.LIST, 'contact_messages');
            } catch {
              return [];
            }
            return [];
          })
      ]);

      cachedMembersCount = countRes;
      cachedEvents = evRes;
      cachedRegistrations = regRes;
      cachedUsers = usersRes;
      cachedAdminIds = adminsRes;
      cachedNews = newsRes;
      cachedMessages = msgsRes;

      // Clean out stale selection IDs
      const regIdSet = new Set(cachedRegistrations.map((r) => r.id));
      selectedRegIds = new Set([...selectedRegIds].filter((id) => regIdSet.has(id)));

      renderDbNotice();
    }

    function buildRingSVG(pct, strokeColor) {
      const clamped = Math.max(0, Math.min(100, Math.round(pct)));
      const radius = 23;
      const circumference = 2 * Math.PI * radius;
      const offset = circumference - (clamped / 100) * circumference;
      return `
        <div class="kpi-ring" aria-hidden="true">
          <svg viewBox="0 0 58 58">
            <circle cx="29" cy="29" r="${radius}" fill="none" stroke="rgba(30, 27, 46, 0.12)" stroke-width="5"></circle>
            <circle cx="29" cy="29" r="${radius}" fill="none" stroke="${strokeColor}" stroke-width="5" stroke-linecap="round"
              stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
          </svg>
          <span class="kpi-ring-pct">${clamped}%</span>
        </div>
      `;
    }

    function renderStatsAndAnalytics() {
      const totalMembers = cachedMembersCount || cachedUsers.length;
      const upcoming = getUpcomingEvents(cachedEvents);
      const totalCapacity = cachedEvents.reduce((acc, ev) => acc + (Number(ev.maxAttendees) || 0), 0);
      const totalTaken = cachedEvents.reduce((acc, ev) => acc + (Number(ev.registeredCount) || 0), 0);
      const occupancyPct = totalCapacity > 0 ? Math.round((totalTaken / totalCapacity) * 100) : 0;

      const pendingRegs = cachedRegistrations.filter((r) => r.status === 'قيد المراجعة');
      const approvedRegs = cachedRegistrations.filter((r) => r.status === 'مقبول');
      const rejectedRegs = cachedRegistrations.filter((r) => r.status === 'مرفوض');

      const pendingShare = cachedRegistrations.length > 0 ? (pendingRegs.length / cachedRegistrations.length) * 100 : 0;
      const upcomingShare = cachedEvents.length > 0 ? (upcoming.length / cachedEvents.length) * 100 : 0;
      const adminCount = Math.max(
        1,
        cachedUsers.filter((u) => fb.isBootstrappedAdminEmail(u.email) || cachedAdminIds.has(u.id)).length
      );
      const adminShare = totalMembers > 0 ? (adminCount / totalMembers) * 100 : 0;

      statsContainer.innerHTML = `
        <article class="card kpi-ring-card">
          <div class="kpi-meta">
            <span class="stat-label">إجمالي الأعضاء</span>
            <span class="stat-value">${totalMembers}</span>
            <span class="stat-sub">${adminCount} مشرف · ${Math.max(0, totalMembers - adminCount)} عضو</span>
          </div>
          ${buildRingSVG(adminShare, 'var(--primary-purple)')}
        </article>
        <article class="card kpi-ring-card">
          <div class="kpi-meta">
            <span class="stat-label">معدل إشغال المقاعد</span>
            <span class="stat-value">${totalTaken}</span>
            <span class="stat-sub">من أصل ${totalCapacity} مقعد متاح</span>
          </div>
          ${buildRingSVG(occupancyPct, 'var(--action-pink)')}
        </article>
        <article class="card kpi-ring-card">
          <div class="kpi-meta">
            <span class="stat-label">الفعاليات القادمة</span>
            <span class="stat-value">${upcoming.length}</span>
            <span class="stat-sub">من أصل ${cachedEvents.length} فعالية</span>
          </div>
          ${buildRingSVG(upcomingShare, 'var(--primary-purple)')}
        </article>
        <article class="card kpi-ring-card">
          <div class="kpi-meta">
            <span class="stat-label">طلبات قيد المراجعة</span>
            <span class="stat-value">${pendingRegs.length}</span>
            <span class="stat-sub">إجمالي الطلبات: ${cachedRegistrations.length}</span>
          </div>
          ${buildRingSVG(pendingShare, 'var(--dark-navy)')}
        </article>
      `;

      // Chart 1: Events capacity & bookings by category
      if (chartCategoriesEl) {
        const categories = ['ورشة', 'ندوة', 'مسابقة', 'رحلة'];
        if (cachedEvents.length === 0) {
          chartCategoriesEl.innerHTML = '<p class="text-muted">أضف فعاليات لعرض تحليل السعة والإشغال حسب الفئة.</p>';
        } else {
          chartCategoriesEl.innerHTML = `
            <div class="bar-chart-list">
              ${categories
                .map((cat) => {
                  const list = cachedEvents.filter((e) => e.type === cat);
                  const cap = list.reduce((s, e) => s + (Number(e.maxAttendees) || 0), 0);
                  const taken = list.reduce((s, e) => s + (Number(e.registeredCount) || 0), 0);
                  const pct = cap > 0 ? Math.round((taken / cap) * 100) : 0;
                  return `
                    <div class="bar-chart-row">
                      <div class="bar-chart-head">
                        <span>${escapeHTML(cat)} (${list.length})</span>
                        <span class="mono-num">${taken}/${cap} (${pct}%)</span>
                      </div>
                      <div class="bar-chart-track">
                        <div class="bar-chart-fill ${pct >= 90 ? 'pink' : ''}" style="width:${pct}%;"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `;
        }
      }

      // Chart 2: Donut ring for registration statuses
      if (chartStatusEl) {
        const totalRegs = cachedRegistrations.length;
        if (totalRegs === 0) {
          chartStatusEl.innerHTML = '<p class="text-muted">سيظهر التوزيع التفاعلي فور استلام أول طلب تسجيل.</p>';
        } else {
          const r = 42;
          const circ = 2 * Math.PI * r;
          const accLen = (approvedRegs.length / totalRegs) * circ;
          const pendLen = (pendingRegs.length / totalRegs) * circ;
          const rejLen = (rejectedRegs.length / totalRegs) * circ;

          chartStatusEl.innerHTML = `
            <div class="donut-wrap">
              <svg width="116" height="116" viewBox="0 0 116 116" aria-label="رسم توزيع حالات الطلبات">
                <circle cx="58" cy="58" r="${r}" fill="none" stroke="rgba(30, 27, 46, 0.08)" stroke-width="14"></circle>
                <circle cx="58" cy="58" r="${r}" fill="none" stroke="#7C3AED" stroke-width="14"
                  stroke-dasharray="${accLen.toFixed(2)} ${circ.toFixed(2)}" transform="rotate(-90 58 58)"></circle>
                <circle cx="58" cy="58" r="${r}" fill="none" stroke="#1E1B2E" stroke-width="14"
                  stroke-dasharray="${pendLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="-${accLen.toFixed(2)}" transform="rotate(-90 58 58)"></circle>
                <circle cx="58" cy="58" r="${r}" fill="none" stroke="#DB2777" stroke-width="14"
                  stroke-dasharray="${rejLen.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="-${(accLen + pendLen).toFixed(2)}" transform="rotate(-90 58 58)"></circle>
                <text x="58" y="63" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-weight="700" font-size="16" fill="#1E1B2E">${totalRegs}</text>
              </svg>
              <div class="donut-legend">
                <div class="donut-legend-row">
                  <span><span class="donut-swatch" style="background:#7C3AED;"></span>مقبول</span>
                  <span class="mono-num">${approvedRegs.length}</span>
                </div>
                <div class="donut-legend-row">
                  <span><span class="donut-swatch" style="background:#1E1B2E;"></span>قيد المراجعة</span>
                  <span class="mono-num">${pendingRegs.length}</span>
                </div>
                <div class="donut-legend-row">
                  <span><span class="donut-swatch" style="background:#DB2777;"></span>مرفوض</span>
                  <span class="mono-num">${rejectedRegs.length}</span>
                </div>
              </div>
            </div>
          `;
        }
      }

      // Chart 3: College academic distribution
      if (chartCollegesEl) {
        const sourceRecords = cachedUsers.length > 0 ? cachedUsers : cachedRegistrations;
        const colleges = Object.keys(TECH_UNIVERSITY_COLLEGES);
        if (sourceRecords.length === 0) {
          chartCollegesEl.innerHTML = '<p class="text-muted">لا توجد بيانات أكاديمية مسجلة بعد.</p>';
        } else {
          const total = sourceRecords.length;
          const counts = colleges.map((col) => ({
            label: col,
            count: sourceRecords.filter((item) => item.college === col).length
          }));
          const unspecified = sourceRecords.filter((item) => !item.college || !colleges.includes(item.college)).length;
          if (unspecified > 0) counts.push({ label: 'غير محدد / أخرى', count: unspecified });

          chartCollegesEl.innerHTML = `
            <div class="bar-chart-list">
              ${counts
                .map((row, idx) => {
                  const pct = total > 0 ? Math.round((row.count / total) * 100) : 0;
                  const fillCls = idx === 1 ? 'pink' : idx >= 2 ? 'navy' : '';
                  return `
                    <div class="bar-chart-row">
                      <div class="bar-chart-head">
                        <span>${escapeHTML(row.label)}</span>
                        <span class="mono-num">${row.count} (${pct}%)</span>
                      </div>
                      <div class="bar-chart-track">
                        <div class="bar-chart-fill ${fillCls}" style="width:${pct}%;"></div>
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `;
        }
      }

      // Quick Pending Queue on Overview
      if (pendingQueueEl) {
        if (pendingRegs.length === 0) {
          pendingQueueEl.innerHTML = '<p class="text-muted">لا توجد طلبات معلقة حالياً. كل الطلبات تمت مراجعتها.</p>';
        } else {
          pendingQueueEl.innerHTML = `
            <div class="queue-list">
              ${pendingRegs
                .slice(0, 5)
                .map(
                  (reg) => `
                    <div class="queue-row">
                      <div class="queue-row-info">
                        <strong>${escapeHTML(reg.studentName)}</strong>
                        <span class="meta-line">
                          <span>${escapeHTML(reg.eventName)}</span>
                          ${reg.seatCode ? `<span class="meta-sep">·</span><span class="mono-num">مقعد ${escapeHTML(reg.seatCode)}</span>` : ''}
                          <span class="meta-sep">·</span>
                          <span>${escapeHTML(reg.college || reg.faculty)}</span>
                        </span>
                      </div>
                      <div class="table-actions">
                        <button type="button" class="btn btn-sm btn-primary quick-reg-btn" data-id="${escapeHTML(reg.id)}" data-status="مقبول">قبول</button>
                        <button type="button" class="btn btn-sm btn-danger-outline quick-reg-btn" data-id="${escapeHTML(reg.id)}" data-status="مرفوض">رفض</button>
                        <button type="button" class="btn btn-sm btn-outline inspect-reg-btn" data-id="${escapeHTML(reg.id)}">تفاصيل</button>
                      </div>
                    </div>
                  `
                )
                .join('')}
            </div>
          `;

          pendingQueueEl.querySelectorAll('.quick-reg-btn').forEach((btn) => {
            btn.addEventListener('click', () =>
              handleRegistrationStatusUpdate(btn.getAttribute('data-id'), btn.getAttribute('data-status'), btn)
            );
          });
          pendingQueueEl.querySelectorAll('.inspect-reg-btn').forEach((btn) => {
            btn.addEventListener('click', () => openRegistrationInspector(btn.getAttribute('data-id')));
          });
        }
      }
    }

    async function handleRegistrationStatusUpdate(regId, nextStatus, triggerBtn = null) {
      if (!regId || !nextStatus) return;
      if (triggerBtn) triggerBtn.disabled = true;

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

          if (prevStatus !== 'مرفوض' && nextStatus === 'مرفوض' && regData.eventId && regData.seatCode) {
            const seatRef = doc(fb.db, 'event_seats', `${regData.eventId}_${regData.seatCode}`);
            tx.delete(seatRef);
          }

          tx.update(regRef, {
            status: nextStatus,
            updatedAt: serverTimestamp()
          });
        });

        await refreshAll();
      } catch (error) {
        if (triggerBtn) triggerBtn.disabled = false;
        if (error?.message === 'CAPACITY_FULL') {
          showAlert(dbAlertEl, 'لا توجد مقاعد متاحة في الفعالية لإعادة قبول هذا الطلب.', 'error');
          return;
        }
        fb.handleFirestoreError(error, fb.OperationType.UPDATE, `registrations/${regId}`);
      }
    }

    async function handleDeleteRegistration(regId) {
      if (!regId) return;
      try {
        await runTransaction(fb.db, async (tx) => {
          const regRef = doc(fb.db, 'registrations', regId);
          const regSnap = await tx.get(regRef);
          if (!regSnap.exists()) return;
          const regData = regSnap.data();
          if (regData.eventId && regData.status !== 'مرفوض') {
            const evRef = doc(fb.db, 'events', regData.eventId);
            const evSnap = await tx.get(evRef);
            if (evSnap.exists()) {
              const cur = Number(evSnap.data().registeredCount) || 0;
              tx.update(evRef, {
                registeredCount: Math.max(0, cur - 1),
                updatedAt: serverTimestamp()
              });
            }
          }
          if (regData.eventId && regData.seatCode) {
            const seatRef = doc(fb.db, 'event_seats', `${regData.eventId}_${regData.seatCode}`);
            tx.delete(seatRef);
          }
          tx.delete(regRef);
        });
        closeInspector();
        await refreshAll();
      } catch (error) {
        fb.handleFirestoreError(error, fb.OperationType.DELETE, `registrations/${regId}`);
      }
    }

    function openRegistrationInspector(regId) {
      const reg = cachedRegistrations.find((r) => r.id === regId);
      if (!reg) return;
      const ev = cachedEvents.find((e) => e.id === reg.eventId);
      const statusBadge =
        reg.status === 'مقبول' ? 'badge-purple' : reg.status === 'مرفوض' ? 'badge-important' : 'badge-neutral';

      openInspector(
        'تفاصيل طلب التسجيل',
        `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;margin-bottom:1rem;">
            <div>
              <h3>${escapeHTML(reg.studentName)}</h3>
              <p class="text-muted" style="font-size:0.86rem;">${escapeHTML(ev ? ev.name : reg.eventName)}</p>
            </div>
            <span class="${statusBadge}">${escapeHTML(reg.status)}</span>
          </div>

          <div class="detail-kv-grid">
            <div>
              <span class="detail-kv-label">البريد الإلكتروني</span>
              <span class="detail-kv-value">${escapeHTML(reg.studentEmail)}</span>
            </div>
            <div>
              <span class="detail-kv-label">رقم الهاتف</span>
              <span class="detail-kv-value mono-num">${escapeHTML(reg.studentPhone)}</span>
            </div>
            <div>
              <span class="detail-kv-label">الكلية</span>
              <span class="detail-kv-value">${escapeHTML(reg.college || '—')}</span>
            </div>
            <div>
              <span class="detail-kv-label">القسم / البرنامج</span>
              <span class="detail-kv-value">${escapeHTML(reg.department || '—')}</span>
            </div>
            <div>
              <span class="detail-kv-label">رقم المقعد بالمسرح</span>
              <span class="detail-kv-value mono-num">${escapeHTML(reg.seatCode || '—')}</span>
            </div>
            <div>
              <span class="detail-kv-label">تاريخ الطلب</span>
              <span class="detail-kv-value">${formatDateArabic(reg.createdAt)}</span>
            </div>
          </div>

          <div id="inspector-reg-confirm"></div>
          <div class="table-actions" style="justify-content:space-between;">
            <div class="table-actions">
              <button type="button" id="ins-accept-btn" class="btn btn-sm btn-primary" ${reg.status === 'مقبول' ? 'disabled' : ''}>اعتماد وقبول</button>
              <button type="button" id="ins-reject-btn" class="btn btn-sm btn-danger-outline" ${reg.status === 'مرفوض' ? 'disabled' : ''}>رفض الطلب</button>
            </div>
            <button type="button" id="ins-delete-btn" class="btn btn-sm btn-outline">حذف نهائي</button>
          </div>
        `
      );

      const acceptBtn = document.getElementById('ins-accept-btn');
      const rejectBtn = document.getElementById('ins-reject-btn');
      const delBtn = document.getElementById('ins-delete-btn');
      const confirmBox = document.getElementById('inspector-reg-confirm');

      if (acceptBtn) {
        acceptBtn.addEventListener('click', async () => {
          await handleRegistrationStatusUpdate(reg.id, 'مقبول', acceptBtn);
          closeInspector();
        });
      }
      if (rejectBtn) {
        rejectBtn.addEventListener('click', async () => {
          await handleRegistrationStatusUpdate(reg.id, 'مرفوض', rejectBtn);
          closeInspector();
        });
      }
      if (delBtn && confirmBox) {
        delBtn.addEventListener('click', () => {
          confirmBox.innerHTML = `
            <div class="alert alert-error" style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;">
              <span>هل تريد حذف هذا الطلب وإرجاع المقعد؟</span>
              <button type="button" id="ins-confirm-del" class="btn btn-sm btn-action">تأكيد الحذف</button>
            </div>
          `;
          const confirmBtn = document.getElementById('ins-confirm-del');
          if (confirmBtn) {
            confirmBtn.addEventListener('click', () => {
              confirmBtn.disabled = true;
              handleDeleteRegistration(reg.id);
            });
          }
        });
      }
    }

    function populateEventDropdownFilter() {
      if (!regEventFilterEl) return;
      const prev = regEventFilterEl.value || 'الكل';
      regEventFilterEl.innerHTML =
        '<option value="الكل">كل الفعاليات</option>' +
        cachedEvents
          .map((ev) => `<option value="${escapeHTML(ev.id)}">${escapeHTML(ev.name)}</option>`)
          .join('');
      if (prev === 'الكل' || cachedEvents.some((e) => e.id === prev)) {
        regEventFilterEl.value = prev;
      } else {
        regEventFilterEl.value = 'الكل';
        regFilterEventId = 'الكل';
      }
    }

    function getFilteredRegistrations() {
      const queryText = regSearchInput ? regSearchInput.value.trim().toLowerCase() : '';
      const filtered = cachedRegistrations.filter((reg) => {
        const matchesStatus = regFilterStatus === 'الكل' || reg.status === regFilterStatus;
        const matchesEvent = regFilterEventId === 'الكل' || reg.eventId === regFilterEventId;
        const ev = cachedEvents.find((item) => item.id === reg.eventId);
        const evTitle = (ev ? ev.name : reg.eventName || '').toLowerCase();
        const matchesSearch =
          !queryText ||
          (reg.studentName || '').toLowerCase().includes(queryText) ||
          (reg.studentEmail || '').toLowerCase().includes(queryText) ||
          (reg.studentPhone || '').toLowerCase().includes(queryText) ||
          (reg.seatCode || '').toLowerCase().includes(queryText) ||
          (reg.faculty || '').toLowerCase().includes(queryText) ||
          evTitle.includes(queryText);
        return matchesStatus && matchesEvent && matchesSearch;
      });

      return [...filtered].sort((a, b) => {
        if (regSortMode === 'oldest') return getDateMillis(a.createdAt) - getDateMillis(b.createdAt);
        if (regSortMode === 'name') return (a.studentName || '').localeCompare(b.studentName || '', 'ar');
        return getDateMillis(b.createdAt) - getDateMillis(a.createdAt);
      });
    }

    function renderBulkBar() {
      if (!bulkBarEl) return;
      if (selectedRegIds.size === 0) {
        bulkBarEl.innerHTML = '';
        return;
      }

      bulkBarEl.innerHTML = `
        <div class="bulk-bar" role="region" aria-label="إجراءات جماعية">
          <span>تم تحديد <span class="mono-num">${selectedRegIds.size}</span> طلب</span>
          <div class="table-actions">
            <button type="button" id="bulk-approve-btn" class="btn btn-sm btn-primary">قبول المحدد</button>
            <button type="button" id="bulk-reject-btn" class="btn btn-sm btn-action">رفض المحدد</button>
            <button type="button" id="bulk-export-btn" class="btn btn-sm btn-outline-light">تصدير المحدد</button>
            <button type="button" id="bulk-clear-btn" class="btn btn-sm btn-outline-light">إلغاء</button>
          </div>
        </div>
      `;

      const approveBtn = document.getElementById('bulk-approve-btn');
      const rejectBtn = document.getElementById('bulk-reject-btn');
      const exportBtn = document.getElementById('bulk-export-btn');
      const clearBtn = document.getElementById('bulk-clear-btn');

      if (clearBtn) {
        clearBtn.addEventListener('click', () => {
          selectedRegIds.clear();
          renderBulkBar();
          renderRegistrationsTable();
        });
      }

      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          const picked = cachedRegistrations.filter((r) => selectedRegIds.has(r.id));
          exportRegistrationsToCSV(picked, 'vibe-club-selected-registrations.csv');
        });
      }

      const runBulkStatus = async (targetStatus, btn) => {
        if (btn) btn.disabled = true;
        const ids = [...selectedRegIds];
        for (const id of ids) {
          await handleRegistrationStatusUpdate(id, targetStatus);
        }
        selectedRegIds.clear();
        await refreshAll();
      };

      if (approveBtn) approveBtn.addEventListener('click', () => runBulkStatus('مقبول', approveBtn));
      if (rejectBtn) rejectBtn.addEventListener('click', () => runBulkStatus('مرفوض', rejectBtn));
    }

    function exportRegistrationsToCSV(list, filename = 'vibe-club-registrations.csv') {
      const headers = ['الاسم', 'البريد الإلكتروني', 'الهاتف', 'الكلية', 'القسم', 'الفعالية', 'المقعد', 'الحالة', 'تاريخ الطلب'];
      const rows = list.map((r) => [
        r.studentName || '',
        r.studentEmail || '',
        r.studentPhone || '',
        r.college || '',
        r.department || '',
        r.eventName || '',
        r.seatCode || '—',
        r.status || '',
        formatDateArabic(r.createdAt)
      ]);
      downloadCSV(filename, headers, rows);
    }

    function renderRegistrationsTable() {
      const sorted = getFilteredRegistrations();

      if (cachedRegistrations.length === 0) {
        tableContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد تسجيلات بعد</h3>
            <p>عند تسجيل الطلبة في الفعاليات ستظهر طلباتهم هنا للمراجعة والاعتماد.</p>
          </div>
        `;
        return;
      }

      if (sorted.length === 0) {
        tableContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد طلبات مطابقة للتصفية</h3>
            <p>جرب تغيير حالة الطلب أو الفعالية أو عبارة البحث.</p>
          </div>
        `;
        return;
      }

      const allSelected = sorted.length > 0 && sorted.every((r) => selectedRegIds.has(r.id));

      const rowsHTML = sorted
        .map((reg) => {
          const ev = cachedEvents.find((item) => item.id === reg.eventId);
          const statusClass =
            reg.status === 'مقبول'
              ? 'badge-purple'
              : reg.status === 'مرفوض'
                ? 'badge-important'
                : 'badge-neutral';
          const checked = selectedRegIds.has(reg.id) ? 'checked' : '';

          return `
            <tr>
              <td class="td-select-cell" data-label="تحديد">
                <input type="checkbox" class="row-check reg-row-check" data-id="${escapeHTML(reg.id)}" ${checked} aria-label="تحديد ${escapeHTML(reg.studentName)}" />
              </td>
              <td data-label="الطالب"><strong>${escapeHTML(reg.studentName)}</strong></td>
              <td data-label="البريد">${escapeHTML(reg.studentEmail)}</td>
              <td data-label="الهاتف" class="mono-num">${escapeHTML(reg.studentPhone)}</td>
              <td data-label="الكلية">${escapeHTML(reg.college || reg.faculty)}</td>
              <td data-label="الفعالية">${escapeHTML(ev ? ev.name : reg.eventName)}</td>
              <td data-label="المقعد">${reg.seatCode ? `<span class="badge-purple mono-num">${escapeHTML(reg.seatCode)}</span>` : '—'}</td>
              <td data-label="الحالة"><span class="${statusClass}">${escapeHTML(reg.status)}</span></td>
              <td data-label="الإجراء">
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
                  <button type="button" class="btn btn-sm btn-outline inspect-reg-btn" data-id="${escapeHTML(reg.id)}">تفاصيل</button>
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
                <th><input type="checkbox" id="reg-select-all" class="row-check" ${allSelected ? 'checked' : ''} aria-label="تحديد الكل" /></th>
                <th>اسم الطالب</th>
                <th>البريد الإلكتروني</th>
                <th>الهاتف</th>
                <th>الكلية</th>
                <th>الفعالية</th>
                <th>المقعد</th>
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

      const selectAll = document.getElementById('reg-select-all');
      if (selectAll) {
        selectAll.addEventListener('change', () => {
          if (selectAll.checked) {
            sorted.forEach((r) => selectedRegIds.add(r.id));
          } else {
            sorted.forEach((r) => selectedRegIds.delete(r.id));
          }
          renderBulkBar();
          renderRegistrationsTable();
        });
      }

      tableContainer.querySelectorAll('.reg-row-check').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = cb.getAttribute('data-id');
          if (!id) return;
          if (cb.checked) selectedRegIds.add(id);
          else selectedRegIds.delete(id);
          renderBulkBar();
        });
      });

      tableContainer.querySelectorAll('.reg-action-btn').forEach((btn) => {
        btn.addEventListener('click', () =>
          handleRegistrationStatusUpdate(btn.getAttribute('data-id'), btn.getAttribute('data-status'), btn)
        );
      });

      tableContainer.querySelectorAll('.inspect-reg-btn').forEach((btn) => {
        btn.addEventListener('click', () => openRegistrationInspector(btn.getAttribute('data-id')));
      });
    }

    function openEditEventModal(evId) {
      const ev = cachedEvents.find((e) => e.id === evId);
      if (!ev) return;

      const minSeats = Math.max(1, Number(ev.registeredCount) || 0);
      openInspector(
        'تعديل بيانات الفعالية',
        `
          <div id="edit-ev-alert"></div>
          <form id="edit-ev-form" novalidate>
            <div class="form-group">
              <label for="edit-ev-name">اسم الفعالية</label>
              <input type="text" id="edit-ev-name" value="${escapeHTML(ev.name)}" required />
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label for="edit-ev-type">نوع الفعالية</label>
                <select id="edit-ev-type">
                  ${['ورشة', 'ندوة', 'مسابقة', 'رحلة']
                    .map((t) => `<option value="${t}" ${ev.type === t ? 'selected' : ''}>${t}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="form-group">
                <label for="edit-ev-max">الحد الأقصى (الحد الأدنى ${minSeats})</label>
                <input type="number" id="edit-ev-max" min="${minSeats}" max="10000" value="${Number(ev.maxAttendees) || 1}" required />
              </div>
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label for="edit-ev-date">الموعد</label>
                <input type="datetime-local" id="edit-ev-date" value="${escapeHTML(toDatetimeLocalValue(ev.date))}" required />
              </div>
              <div class="form-group">
                <label for="edit-ev-location">المكان</label>
                <input type="text" id="edit-ev-location" value="${escapeHTML(ev.location)}" required />
              </div>
            </div>
            <div class="form-group">
              <label for="edit-ev-seating">نظام المقاعد والحجز</label>
              <select id="edit-ev-seating">
                <option value="theater" ${ev.seatingMode !== 'general' ? 'selected' : ''}>مسرح الجامعة التفاعلي (اختيار المقعد)</option>
                <option value="general" ${ev.seatingMode === 'general' ? 'selected' : ''}>حجز عام بدون خريطة مقاعد</option>
              </select>
            </div>
            <div class="form-group">
              <label for="edit-ev-desc">الوصف</label>
              <textarea id="edit-ev-desc" required>${escapeHTML(ev.description)}</textarea>
            </div>
            <div class="table-actions" style="justify-content:space-between;">
              <button type="submit" id="edit-ev-save" class="btn btn-primary">حفظ التعديلات</button>
              <button type="button" id="edit-ev-cancel" class="btn btn-outline">إلغاء</button>
            </div>
          </form>
        `
      );

      const form = document.getElementById('edit-ev-form');
      const alertEl = document.getElementById('edit-ev-alert');
      const cancelBtn = document.getElementById('edit-ev-cancel');
      if (cancelBtn) cancelBtn.addEventListener('click', closeInspector);

      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          showAlert(alertEl, '');
          const name = document.getElementById('edit-ev-name').value.trim();
          const type = document.getElementById('edit-ev-type').value;
          const maxAttendees = Number(document.getElementById('edit-ev-max').value);
          const date = document.getElementById('edit-ev-date').value;
          const location = document.getElementById('edit-ev-location').value.trim();
          const seatingMode = document.getElementById('edit-ev-seating')?.value === 'general' ? 'general' : 'theater';
          const description = document.getElementById('edit-ev-desc').value.trim();

          if (name.length < 3 || name.length > 160) {
            showAlert(alertEl, 'اسم الفعالية يجب أن يكون بين 3 و160 حرفاً.', 'error');
            return;
          }
          if (description.length < 10 || description.length > 3000) {
            showAlert(alertEl, 'الوصف يجب أن يكون بين 10 و3000 حرف.', 'error');
            return;
          }
          if (!date || Number.isNaN(new Date(date).getTime())) {
            showAlert(alertEl, 'يرجى تحديد تاريخ صحيح.', 'error');
            return;
          }
          if (location.length < 2 || location.length > 180) {
            showAlert(alertEl, 'يرجى إدخال مكان صحيح.', 'error');
            return;
          }
          if (!Number.isInteger(maxAttendees) || maxAttendees < minSeats || maxAttendees > 10000) {
            showAlert(alertEl, `الحد الأقصى يجب أن يكون رقماً صحيحاً لا يقل عن المسجلين حالياً (${minSeats}).`, 'error');
            return;
          }

          const saveBtn = document.getElementById('edit-ev-save');
          if (saveBtn) saveBtn.disabled = true;

          const updatePayload = {
            name,
            type,
            date,
            location,
            maxAttendees,
            seatingMode,
            description,
            updatedAt: serverTimestamp()
          };

          try {
            try {
              await updateDoc(doc(fb.db, 'events', ev.id), updatePayload);
            } catch (firstErr) {
              const isPerm =
                firstErr?.code === 'permission-denied' ||
                String(firstErr?.message || '').toLowerCase().includes('permission');
              if (isPerm && seatingMode === 'theater') {
                const legacyPayload = { ...updatePayload };
                delete legacyPayload.seatingMode;
                await updateDoc(doc(fb.db, 'events', ev.id), legacyPayload);
              } else {
                throw firstErr;
              }
            }
            closeInspector();
            await refreshAll();
          } catch (error) {
            if (saveBtn) saveBtn.disabled = false;
            try {
              fb.handleFirestoreError(error, fb.OperationType.UPDATE, `events/${ev.id}`);
            } catch {
              showAlert(alertEl, 'تعذر تحديث بيانات الفعالية حالياً. تأكد من نشر أحدث قواعد firestore.rules في Firebase Console.', 'error');
            }
          }
        });
      }
    }

    function openDeleteEventConfirm(evId) {
      const ev = cachedEvents.find((e) => e.id === evId);
      if (!ev) return;

      openInspector(
        'تأكيد حذف الفعالية',
        `
          <p style="margin-bottom:1rem;">
            هل أنت متأكد من حذف فعالية <strong>${escapeHTML(ev.name)}</strong>؟ هذا الإجراء نهائي ولا يمكن التراجع عنه.
          </p>
          <div class="table-actions">
            <button type="button" id="confirm-del-event-btn" class="btn btn-action">نعم، احذف الفعالية</button>
            <button type="button" id="cancel-del-event-btn" class="btn btn-outline">إلغاء</button>
          </div>
        `
      );

      document.getElementById('cancel-del-event-btn')?.addEventListener('click', closeInspector);
      document.getElementById('confirm-del-event-btn')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        try {
          await deleteDoc(doc(fb.db, 'events', ev.id));
          closeInspector();
          await refreshAll();
        } catch (error) {
          btn.disabled = false;
          fb.handleFirestoreError(error, fb.OperationType.DELETE, `events/${ev.id}`);
        }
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

      const now = Date.now();
      const queryText = eventsSearchInput ? eventsSearchInput.value.trim().toLowerCase() : '';

      const filtered = cachedEvents.filter((ev) => {
        const ts = getDateMillis(ev.date);
        const max = Math.max(1, Number(ev.maxAttendees) || 1);
        const taken = Math.max(0, Number(ev.registeredCount) || 0);
        const isFull = taken >= max;

        let matchesMode = true;
        if (evFilterMode === 'القادمة') matchesMode = ts >= now;
        else if (evFilterMode === 'المنتهية') matchesMode = ts < now;
        else if (evFilterMode === 'مكتملة') matchesMode = isFull;

        const matchesSearch =
          !queryText ||
          (ev.name || '').toLowerCase().includes(queryText) ||
          (ev.location || '').toLowerCase().includes(queryText) ||
          (ev.type || '').toLowerCase().includes(queryText);

        return matchesMode && matchesSearch;
      });

      if (filtered.length === 0) {
        eventsTableEl.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد فعاليات مطابقة</h3>
            <p>جرب تغيير التصفية أو عبارة البحث.</p>
          </div>
        `;
        return;
      }

      const sorted = [...filtered].sort((a, b) => getDateMillis(a.date) - getDateMillis(b.date));

      const rowsHTML = sorted
        .map((ev) => {
          const max = Math.max(1, Number(ev.maxAttendees) || 1);
          const regCount = Math.max(0, Number(ev.registeredCount) || 0);
          const pct = Math.min(100, Math.round((regCount / max) * 100));
          const isFull = regCount >= max;

          return `
            <tr>
              <td data-label="الفعالية"><strong>${escapeHTML(ev.name)}</strong></td>
              <td data-label="النوع"><span class="badge-purple">${escapeHTML(ev.type)}</span></td>
              <td data-label="الموعد" class="tabular-nums">${formatDateArabic(ev.date)}</td>
              <td data-label="المكان">${escapeHTML(ev.location)}</td>
              <td data-label="الإشغال">
                <div class="mono-num" style="font-weight:700;font-size:0.84rem;">
                  ${regCount} / ${max} (${pct}%)
                </div>
                <div class="progress-track">
                  <div class="progress-fill ${isFull ? 'full' : ''}" style="width:${pct}%;"></div>
                </div>
              </td>
              <td data-label="الإجراء">
                <div class="table-actions">
                  <button type="button" class="btn btn-sm btn-primary edit-event-btn" data-event-id="${escapeHTML(ev.id)}">تعديل</button>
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

      eventsTableEl.querySelectorAll('.edit-event-btn').forEach((btn) => {
        btn.addEventListener('click', () => openEditEventModal(btn.getAttribute('data-event-id')));
      });

      eventsTableEl.querySelectorAll('.delete-event-btn').forEach((btn) => {
        btn.addEventListener('click', () => openDeleteEventConfirm(btn.getAttribute('data-event-id')));
      });
    }

    function populateMembersCollegeFilter() {
      if (!membersCollegeEl) return;
      const prev = membersCollegeEl.value || 'الكل';
      const colleges = Object.keys(TECH_UNIVERSITY_COLLEGES);
      membersCollegeEl.innerHTML =
        '<option value="الكل">كل الكليات</option>' +
        colleges.map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
      if (prev === 'الكل' || colleges.includes(prev)) {
        membersCollegeEl.value = prev;
      }
    }

    function getFilteredMembers() {
      const q = membersSearchInput ? membersSearchInput.value.trim().toLowerCase() : '';
      const col = membersCollegeEl ? membersCollegeEl.value : 'الكل';

      return cachedUsers.filter((u) => {
        const isRoot = fb.isBootstrappedAdminEmail(u.email);
        const isTargetAdmin = isRoot || cachedAdminIds.has(u.id);

        let matchesRole = true;
        if (memberRoleFilter === 'مشرف') matchesRole = isTargetAdmin;
        else if (memberRoleFilter === 'طالب') matchesRole = u.accountType === 'طالب';
        else if (memberRoleFilter === 'عضو نادي') matchesRole = u.accountType === 'عضو نادي';

        const matchesCol = col === 'الكل' || u.college === col;
        const matchesQ =
          !q ||
          (u.name || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.faculty || '').toLowerCase().includes(q);

        return matchesRole && matchesCol && matchesQ;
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

      const filtered = getFilteredMembers();
      if (filtered.length === 0) {
        membersTableEl.innerHTML = `
          <div class="empty-state">
            <h3>لا يوجد أعضاء مطابقون للتصفية</h3>
            <p>جرب تغيير تصفية الصلاحية أو الكلية أو البحث.</p>
          </div>
        `;
        return;
      }

      const rowsHTML = filtered
        .map((u) => {
          const isTargetRootAdmin = fb.isBootstrappedAdminEmail(u.email);
          const isTargetAdmin = isTargetRootAdmin || cachedAdminIds.has(u.id);
          const isSelf = u.id === session.uid;

          return `
            <tr>
              <td data-label="الاسم"><strong>${escapeHTML(u.name)}</strong></td>
              <td data-label="البريد">${escapeHTML(u.email)}</td>
              <td data-label="النوع">${escapeHTML(u.accountType)}</td>
              <td data-label="الكلية">${escapeHTML(u.faculty || u.college || '—')}</td>
              <td data-label="الدور">
                ${
                  isTargetAdmin
                    ? '<span class="badge-important">مشرف</span>'
                    : '<span class="badge-neutral">عضو</span>'
                }
              </td>
              <td data-label="الصلاحية">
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

    function openEditNewsModal(newsId) {
      const item = cachedNews.find((n) => n.id === newsId);
      if (!item) return;

      openInspector(
        'تعديل الخبر',
        `
          <div id="edit-news-alert"></div>
          <form id="edit-news-form" novalidate>
            <div class="form-group">
              <label for="edit-news-title">عنوان الخبر</label>
              <input type="text" id="edit-news-title" value="${escapeHTML(item.title)}" required />
            </div>
            <div class="form-group">
              <label for="edit-news-content">تفاصيل الخبر</label>
              <textarea id="edit-news-content" required>${escapeHTML(item.content)}</textarea>
            </div>
            <div class="table-actions" style="justify-content:space-between;">
              <button type="submit" id="edit-news-save" class="btn btn-primary">حفظ التعديل</button>
              <button type="button" id="edit-news-cancel" class="btn btn-outline">إلغاء</button>
            </div>
          </form>
        `
      );

      document.getElementById('edit-news-cancel')?.addEventListener('click', closeInspector);
      document.getElementById('edit-news-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const alertEl = document.getElementById('edit-news-alert');
        const title = document.getElementById('edit-news-title').value.trim();
        const content = document.getElementById('edit-news-content').value.trim();

        if (title.length < 3 || title.length > 180 || content.length < 6 || content.length > 2500) {
          showAlert(alertEl, 'يرجى إدخال عنوان (3-180 حرفاً) ومحتوى واضح (6-2500 حرف).', 'error');
          return;
        }
        const saveBtn = document.getElementById('edit-news-save');
        if (saveBtn) saveBtn.disabled = true;

        try {
          await updateDoc(doc(fb.db, 'news', item.id), { title, content });
          closeInspector();
          await refreshAll();
        } catch (error) {
          if (saveBtn) saveBtn.disabled = false;
          try {
            fb.handleFirestoreError(error, fb.OperationType.UPDATE, `news/${item.id}`);
          } catch {
            showAlert(alertEl, 'تعذر تعديل الخبر حالياً.', 'error');
          }
        }
      });
    }

    function renderNewsList() {
      if (!newsListEl) return;
      const q = newsSearchInput ? newsSearchInput.value.trim().toLowerCase() : '';
      const filtered = cachedNews.filter(
        (n) => !q || (n.title || '').toLowerCase().includes(q) || (n.content || '').toLowerCase().includes(q)
      );

      if (cachedNews.length === 0) {
        newsListEl.innerHTML = '<p class="text-muted">لا توجد أخبار منشورة حالياً.</p>';
        return;
      }
      if (filtered.length === 0) {
        newsListEl.innerHTML = '<p class="text-muted">لا توجد أخبار مطابقة للبحث.</p>';
        return;
      }

      newsListEl.innerHTML = filtered
        .map(
          (n) => `
            <div class="card" style="padding:1rem;margin-bottom:0.75rem;">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;">
                <div>
                  <strong>${escapeHTML(n.title)}</strong>
                  <p class="text-muted" style="font-size:0.84rem;margin-top:0.2rem;">${formatDateArabic(n.createdAt, false)}</p>
                </div>
                <div class="table-actions">
                  <button type="button" class="btn btn-sm btn-outline edit-news-btn" data-news-id="${escapeHTML(n.id)}">تعديل</button>
                  <button type="button" class="btn btn-sm btn-danger-outline delete-news-btn" data-news-id="${escapeHTML(n.id)}">حذف</button>
                </div>
              </div>
              <p class="text-muted" style="font-size:0.9rem;">${escapeHTML(n.content)}</p>
            </div>
          `
        )
        .join('');

      newsListEl.querySelectorAll('.edit-news-btn').forEach((btn) => {
        btn.addEventListener('click', () => openEditNewsModal(btn.getAttribute('data-news-id')));
      });
      newsListEl.querySelectorAll('.delete-news-btn').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-news-id');
          if (!id) return;
          btn.disabled = true;
          try {
            await deleteDoc(doc(fb.db, 'news', id));
            await refreshAll();
          } catch (error) {
            btn.disabled = false;
            fb.handleFirestoreError(error, fb.OperationType.DELETE, `news/${id}`);
          }
        });
      });
    }

    function renderMessagesList() {
      if (!msgListEl) return;
      const q = msgSearchInput ? msgSearchInput.value.trim().toLowerCase() : '';
      const filtered = cachedMessages.filter(
        (m) =>
          !q ||
          (m.name || '').toLowerCase().includes(q) ||
          (m.email || '').toLowerCase().includes(q) ||
          (m.message || '').toLowerCase().includes(q)
      );

      if (cachedMessages.length === 0) {
        msgListEl.innerHTML = '<p class="text-muted">لا توجد رسائل تواصل واردة حتى الآن.</p>';
        return;
      }
      if (filtered.length === 0) {
        msgListEl.innerHTML = '<p class="text-muted">لا توجد رسائل مطابقة للبحث.</p>';
        return;
      }

      msgListEl.innerHTML = filtered
        .map(
          (m) => `
            <div class="card" style="padding:1rem;margin-bottom:0.75rem;">
              <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
                <div>
                  <strong>${escapeHTML(m.name)}</strong>
                  <span class="text-muted" style="font-size:0.85rem;margin-inline-start:0.5rem;">${escapeHTML(m.email)}</span>
                </div>
                <div class="table-actions">
                  <a href="mailto:${encodeURIComponent(m.email || '')}?subject=${encodeURIComponent('رد من إدارة Vibe Club')}" class="btn btn-sm btn-primary">رد بالبريد</a>
                  <button type="button" class="btn btn-sm btn-danger-outline delete-msg-btn" data-msg-id="${escapeHTML(m.id)}">حذف</button>
                </div>
              </div>
              <p class="text-muted" style="margin-top:0.45rem;">${escapeHTML(m.message)}</p>
              <p class="text-muted" style="font-size:0.8rem;">${formatDateArabic(m.createdAt)}</p>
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
            await refreshAll();
          } catch (error) {
            btn.disabled = false;
            fb.handleFirestoreError(error, fb.OperationType.DELETE, `contact_messages/${id}`);
          }
        });
      });
    }

    async function refreshAll() {
      await loadDashboardData();
      updateNavBadges();
      populateEventDropdownFilter();
      populateMembersCollegeFilter();
      renderStatsAndAnalytics();
      renderBulkBar();
      renderRegistrationsTable();
      renderEventsManagerTable();
      renderMembersManagerTable();
      renderNewsList();
      renderMessagesList();
    }

    // Wire Sidebar & Mobile Workspace Tabs
    document.querySelectorAll('[data-dash-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => switchTab(tabBtn.getAttribute('data-dash-tab')));
    });

    document.querySelectorAll('[data-dash-jump]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-dash-jump')));
    });

    // Wire Registrations Toolbar
    document.querySelectorAll('[data-reg-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-reg-filter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        regFilterStatus = btn.getAttribute('data-reg-filter') || 'الكل';
        renderRegistrationsTable();
      });
    });

    if (regEventFilterEl) {
      regEventFilterEl.addEventListener('change', () => {
        regFilterEventId = regEventFilterEl.value || 'الكل';
        renderRegistrationsTable();
      });
    }

    if (regSortEl) {
      regSortEl.addEventListener('change', () => {
        regSortMode = regSortEl.value || 'newest';
        renderRegistrationsTable();
      });
    }

    if (regSearchInput) {
      regSearchInput.addEventListener('input', renderRegistrationsTable);
    }

    // Wire Events Toolbar
    document.querySelectorAll('[data-ev-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-ev-filter]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        evFilterMode = btn.getAttribute('data-ev-filter') || 'الكل';
        renderEventsManagerTable();
      });
    });

    if (eventsSearchInput) {
      eventsSearchInput.addEventListener('input', renderEventsManagerTable);
    }

    // Wire Members Toolbar
    document.querySelectorAll('[data-member-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-member-role]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        memberRoleFilter = btn.getAttribute('data-member-role') || 'الكل';
        renderMembersManagerTable();
      });
    });

    if (membersCollegeEl) membersCollegeEl.addEventListener('change', renderMembersManagerTable);
    if (membersSearchInput) membersSearchInput.addEventListener('input', renderMembersManagerTable);
    if (membersExportBtn) {
      membersExportBtn.addEventListener('click', () => {
        const list = getFilteredMembers();
        downloadCSV(
          'vibe-club-members.csv',
          ['الاسم', 'البريد الإلكتروني', 'نوع الحساب', 'الكلية', 'القسم', 'الدور'],
          list.map((u) => {
            const isAdm = fb.isBootstrappedAdminEmail(u.email) || cachedAdminIds.has(u.id);
            return [u.name || '', u.email || '', u.accountType || '', u.college || '', u.department || '', isAdm ? 'مشرف' : 'عضو'];
          })
        );
      });
    }

    // Wire News Form & Search
    if (newsForm) {
      const titleInput = document.getElementById('news-title');
      const contentInput = document.getElementById('news-content');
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
          await refreshAll();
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
    }
    if (newsSearchInput) newsSearchInput.addEventListener('input', renderNewsList);
    if (msgSearchInput) msgSearchInput.addEventListener('input', renderMessagesList);

    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', () => {
        const list = getFilteredRegistrations();
        exportRegistrationsToCSV(list, 'vibe-club-registrations.csv');
      });
    }

    if (refreshBtn) {
      refreshBtn.addEventListener('click', refreshAll);
    }

    renderSidebarProfile();
    await refreshAll();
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
    const theaterPreviewBox = document.getElementById('add-event-theater-preview');
    const seatingRadios = form.querySelectorAll('input[name="event-seating-mode"]');

    if (alertBox && fb.getDbStatus().adminRulePending) {
      const projectId = fb.firebaseConfig?.projectId || 'vibe-club-aad53';
      alertBox.innerHTML = `
        <div class="alert alert-error" role="alert" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
          <span>
            تنبيه: قواعد الأمان المنشورة في Firebase Console لا تتضمن بعد صلاحيات البريد
            (<strong>${escapeHTML(session.email || '')}</strong>). انشر أحدث ملف <code>firestore.rules</code> في Firebase Console قبل الحفظ.
          </span>
          <a href="https://console.firebase.google.com/project/${encodeURIComponent(projectId)}/firestore/rules" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-action">
            فتح Rules في Firebase
          </a>
        </div>
      `;
    }

    const nameErr = document.getElementById('event-name-error');
    const descErr = document.getElementById('event-description-error');
    const dateErr = document.getElementById('event-date-error');
    const locErr = document.getElementById('event-location-error');
    const maxErr = document.getElementById('event-max-error');

    let uploadedImageDataUrl = '';
    let previewSelectedSeat = '';

    function getSelectedSeatingMode() {
      const checked = form.querySelector('input[name="event-seating-mode"]:checked');
      return checked && checked.value === 'general' ? 'general' : 'theater';
    }

    function renderLiveTheaterPreview() {
      if (!theaterPreviewBox) return;
      const mode = getSelectedSeatingMode();
      if (mode !== 'theater') {
        theaterPreviewBox.innerHTML = '';
        previewSelectedSeat = '';
        return;
      }
      if (!window.ClubTheater) return;
      const cap = Math.max(8, Math.min(360, Number(maxInput.value) || 48));
      window.ClubTheater.renderTheaterHall(theaterPreviewBox, {
        maxAttendees: cap,
        occupiedSeats: [],
        initialSelectedSeat: previewSelectedSeat,
        mode: 'select',
        onSelect: (seatObj) => {
          previewSelectedSeat = seatObj ? seatObj.code : '';
        }
      });
    }

    seatingRadios.forEach((radio) => {
      radio.addEventListener('change', renderLiveTheaterPreview);
    });
    if (maxInput) {
      maxInput.addEventListener('input', renderLiveTheaterPreview);
    }
    renderLiveTheaterPreview();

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
      const seatingMode = getSelectedSeatingMode();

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
      const activeUid = fb.auth?.currentUser?.uid || session.uid;
      const payload = {
        name,
        description,
        type,
        date,
        location,
        maxAttendees,
        registeredCount: 0,
        seatingMode,
        createdBy: activeUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (uploadedImageDataUrl) {
        payload.image = uploadedImageDataUrl;
      }

      try {
        const evRef = doc(collection(fb.db, 'events'));
        try {
          await setDoc(evRef, payload);
        } catch (firstErr) {
          const isPerm =
            firstErr?.code === 'permission-denied' ||
            String(firstErr?.message || '').toLowerCase().includes('permission');
          if (isPerm && seatingMode === 'theater') {
            const legacyPayload = { ...payload };
            delete legacyPayload.seatingMode;
            await setDoc(evRef, legacyPayload);
          } else {
            throw firstErr;
          }
        }

        const pickedSeatParam =
          seatingMode === 'theater' && previewSelectedSeat
            ? `&seat=${encodeURIComponent(previewSelectedSeat)}`
            : '';
        const detailsUrl = `event-details.html?id=${encodeURIComponent(evRef.id)}`;
        const registerUrl = `register-event.html?id=${encodeURIComponent(evRef.id)}${pickedSeatParam}`;

        form.reset();
        uploadedImageDataUrl = '';
        previewSelectedSeat = '';
        if (previewBox) {
          previewBox.innerHTML = '<span>معاينة الصورة ستظهر هنا فور اختيارها</span>';
        }
        renderLiveTheaterPreview();

        if (alertBox) {
          alertBox.innerHTML = `
            <div class="alert alert-success" role="status" style="display:flex;flex-direction:column;gap:0.75rem;">
              <strong>تمت إضافة الفعالية ونشرها بنجاح!</strong>
              <div style="display:flex;flex-wrap:wrap;gap:0.65rem;">
                <a href="${registerUrl}" class="btn btn-sm btn-action">${seatingMode === 'theater' ? 'افتح نموذج حجز المقعد الآن' : 'افتح نموذج التسجيل'}</a>
                <a href="${detailsUrl}" class="btn btn-sm btn-outline">عرض صفحة الفعالية</a>
              </div>
            </div>
          `;
          alertBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      } catch (error) {
        const rawMsg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
        const isPermissionErr = error?.code === 'permission-denied' || rawMsg.includes('permission');
        const isOfflineErr = rawMsg.includes('offline') || rawMsg.includes('unavailable');
        try {
          fb.handleFirestoreError(error, fb.OperationType.CREATE, 'events');
        } catch {
          if (isPermissionErr) {
            showAlert(
              alertBox,
              `رفضت قواعد Firestore حفظ الفعالية لحساب (${session.email}). يرجى نسخ أحدث قواعد firestore.rules ونشرها في Firebase Console، أو ترقية هذا الحساب من حساب المشرف الأساسي.`,
              'error'
            );
          } else if (isOfflineErr) {
            showAlert(
              alertBox,
              'تعذر الاتصال بخادم Firestore حالياً. تحقق من اتصال الإنترنت ثم أعد المحاولة.',
              'error'
            );
          } else {
            showAlert(
              alertBox,
              'تعذر حفظ الفعالية في قاعدة البيانات. تحقق من تفعيل Firestore وصلاحيات المشرف.',
              'error'
            );
          }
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
