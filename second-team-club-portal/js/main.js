/**
 * main.js — Shared layout (Navbar & Footer), Firebase readiness bridge, and common utilities
 */
(function () {
  'use strict';

  function escapeHTML(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getQueryParam(name) {
    const params = new URLSearchParams(window.location.search);
    return params.get(name);
  }

  function toDateObject(value) {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value.toDate === 'function') return value.toDate();
    if (typeof value.seconds === 'number') return new Date(value.seconds * 1000);
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  function getDateMillis(value) {
    const date = toDateObject(value);
    return date ? date.getTime() : 0;
  }

  function formatDateArabic(dateValue, includeTime = true) {
    if (!dateValue) return 'غير محدد';
    const date = toDateObject(dateValue);
    if (!date) return escapeHTML(String(dateValue));
    try {
      const options = includeTime
        ? { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }
        : { year: 'numeric', month: 'long', day: 'numeric' };
      return new Intl.DateTimeFormat('ar-EG', options).format(date);
    } catch {
      return date.toLocaleDateString();
    }
  }

  function getCurrentPageName() {
    const path = window.location.pathname.split('/').pop();
    return path && path.length > 0 ? path : 'index.html';
  }

  let activeSession = null;

  function setSessionCache(session) {
    activeSession = session && session.uid && session.emailVerified ? session : null;
  }

  function getSession() {
    return activeSession;
  }

  async function waitForClubFirebase() {
    if (window.ClubFirebaseReady) {
      const fb = await window.ClubFirebaseReady;
      setSessionCache(fb.getSession());
      return fb;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error('تعذر تحميل خدمات Firebase. يرجى تحديث الصفحة.'));
      }, 15000);

      window.addEventListener(
        'club-firebase-ready',
        async () => {
          clearTimeout(timer);
          try {
            const fb = await window.ClubFirebaseReady;
            setSessionCache(fb.getSession());
            resolve(fb);
          } catch (err) {
            reject(err);
          }
        },
        { once: true }
      );
    });
  }

  function showAlert(container, message, type = 'error') {
    if (!container) return;
    if (!message) {
      container.innerHTML = '';
      return;
    }
    const cls = type === 'success' ? 'alert alert-success' : 'alert alert-error';
    container.innerHTML = `<div class="${cls}" role="alert">${escapeHTML(message)}</div>`;
  }

  function renderMediaFallbackHTML(label = 'Vibe Club') {
    return `
      <div class="media-fallback" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="4" width="18" height="16" rx="2"></rect>
          <path d="M8 2v4M16 2v4M3 10h18"></path>
        </svg>
        <span>${escapeHTML(label)}</span>
      </div>
    `;
  }

  async function handleNavbarLogout() {
    try {
      const fb = await waitForClubFirebase();
      await fb.authFns.signOut(fb.auth);
    } catch (err) {
      console.error('Logout error:', err);
    }
    setSessionCache(null);
    window.location.href = 'login.html';
  }

  function renderUserAvatarInner(session) {
    if (session && session.photoURL) {
      return `<img src="${escapeHTML(session.photoURL)}" alt="${escapeHTML(session.name)}" referrerpolicy="no-referrer" />`;
    }
    const ch = session && session.name ? session.name.trim().charAt(0).toUpperCase() : 'م';
    return escapeHTML(ch);
  }

  function getBottomNavIcon(name) {
    if (name === 'home') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-5h4v5h5V9.5"/></svg>';
    }
    if (name === 'events') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>';
    }
    if (name === 'members') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16.5 14.5c2.4.4 4.5 2.1 4.5 5.5"/></svg>';
    }
    if (name === 'dashboard') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="8" height="9" rx="2"/><rect x="13" y="3" width="8" height="5" rx="2"/><rect x="13" y="10" width="8" height="11" rx="2"/><rect x="3" y="14" width="8" height="7" rx="2"/></svg>';
    }
    if (name === 'profile') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-3.8 3.6-6 8-6s8 2.2 8 6"/></svg>';
    }
    if (name === 'more') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H3"/></svg>';
  }

  function ensureMobileAppShell(currentPage, session) {
    let bottomNav = document.getElementById('mobile-bottom-nav');
    if (!bottomNav) {
      bottomNav = document.createElement('nav');
      bottomNav.id = 'mobile-bottom-nav';
      bottomNav.className = 'mobile-bottom-nav';
      bottomNav.setAttribute('aria-label', 'التنقل السريع للهاتف');
      document.body.appendChild(bottomNav);
    }

    const fourthTab = session
      ? session.isAdmin
        ? { href: 'dashboard.html', label: 'الإدارة', icon: 'dashboard' }
        : { href: 'profile.html', label: 'حسابي', icon: 'profile' }
      : { href: 'login.html', label: 'دخول', icon: 'login' };

    const tabItems = [
      { href: 'index.html', label: 'الرئيسية', icon: 'home' },
      { href: 'events.html', label: 'الفعاليات', icon: 'events' },
      { href: 'members.html', label: 'الأعضاء', icon: 'members' },
      fourthTab
    ];

    const isMorePage = ['about.html', 'contact.html', 'add-event.html', 'register.html'].includes(currentPage) ||
      (session && session.isAdmin && currentPage === 'profile.html');

    bottomNav.innerHTML =
      tabItems
        .map((tab) => {
          const active = currentPage === tab.href ? 'active' : '';
          return `
            <a href="${tab.href}" class="bottom-tab-item ${active}">
              ${getBottomNavIcon(tab.icon)}
              <span>${tab.label}</span>
            </a>
          `;
        })
        .join('') +
      `
        <button type="button" id="mobile-more-trigger" class="bottom-tab-item ${isMorePage ? 'active' : ''}" aria-expanded="false" aria-controls="mobile-more-sheet">
          ${getBottomNavIcon('more')}
          <span>المزيد</span>
        </button>
      `;

    let backdrop = document.getElementById('mobile-sheet-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'mobile-sheet-backdrop';
      backdrop.className = 'sheet-backdrop';
      document.body.appendChild(backdrop);
    }

    let sheet = document.getElementById('mobile-more-sheet');
    if (!sheet) {
      sheet = document.createElement('aside');
      sheet.id = 'mobile-more-sheet';
      sheet.className = 'bottom-sheet';
      sheet.setAttribute('role', 'dialog');
      sheet.setAttribute('aria-modal', 'true');
      sheet.setAttribute('aria-label', 'قائمة المزيد');
      document.body.appendChild(sheet);
    }

    const sheetProfileHTML = session
      ? `
        <div class="sheet-profile-card">
          <div style="display:flex;align-items:center;gap:0.75rem;min-width:0;">
            <span class="admin-avatar" style="width:42px;height:42px;font-size:1rem;">${renderUserAvatarInner(session)}</span>
            <div style="min-width:0;">
              <h3>${escapeHTML(session.name)}</h3>
              <p>${escapeHTML(session.email)}</p>
            </div>
          </div>
          <span class="${session.isAdmin ? 'badge-important' : 'badge-purple'}">${session.isAdmin ? 'مشرف' : escapeHTML(session.accountType)}</span>
        </div>
      `
      : `
        <div class="sheet-profile-card">
          <div>
            <h3>مرحباً بك في Vibe Club</h3>
            <p>سجّل دخولك لمتابعة حجوزاتك وفعالياتك.</p>
          </div>
          <a href="login.html" class="btn btn-sm btn-action">تسجيل الدخول</a>
        </div>
      `;

    const sheetLinks = [
      { href: 'about.html', label: 'عن النادي', icon: 'home' },
      { href: 'contact.html', label: 'تواصل معنا', icon: 'events' }
    ];

    if (session) {
      sheetLinks.unshift({ href: 'profile.html', label: 'ملفي الشخصي وحجوزاتي', icon: 'profile' });
      if (session.isAdmin) {
        sheetLinks.unshift({ href: 'dashboard.html', label: 'لوحة تحكم الإدارة', icon: 'dashboard' });
        sheetLinks.push({ href: 'add-event.html', label: '+ إضافة فعالية جديدة', icon: 'events' });
      }
    } else {
      sheetLinks.unshift({ href: 'register.html', label: 'إنشاء حساب طالب جديد', icon: 'profile' });
    }

    sheet.innerHTML = `
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="sheet-header">
        <h3>التنقل السريع</h3>
        <button type="button" id="mobile-sheet-close" class="sheet-close-btn" aria-label="إغلاق القائمة">✕</button>
      </div>
      ${sheetProfileHTML}
      <div class="sheet-menu-list">
        ${sheetLinks
          .map(
            (link) => `
              <a href="${link.href}" class="sheet-row-link">
                <span class="sheet-row-main">
                  <span class="sheet-row-icon">${getBottomNavIcon(link.icon)}</span>
                  <span>${link.label}</span>
                </span>
                <span aria-hidden="true">‹</span>
              </a>
            `
          )
          .join('')}
        ${
          session
            ? `<button type="button" id="sheet-logout-btn" class="btn btn-danger-outline" style="width:100%;margin-top:0.5rem;">تسجيل الخروج</button>`
            : ''
        }
      </div>
    `;

    const moreBtn = document.getElementById('mobile-more-trigger');
    const closeBtn = document.getElementById('mobile-sheet-close');
    const sheetLogout = document.getElementById('sheet-logout-btn');

    function closeMoreSheet() {
      sheet.classList.remove('open');
      backdrop.classList.remove('open');
      if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
    }

    function openMoreSheet() {
      sheet.classList.add('open');
      backdrop.classList.add('open');
      if (moreBtn) moreBtn.setAttribute('aria-expanded', 'true');
    }

    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        if (sheet.classList.contains('open')) {
          closeMoreSheet();
        } else {
          openMoreSheet();
        }
      });
    }
    if (closeBtn) closeBtn.addEventListener('click', closeMoreSheet);
    backdrop.onclick = closeMoreSheet;
    if (sheetLogout) {
      sheetLogout.addEventListener('click', () => {
        closeMoreSheet();
        handleNavbarLogout();
      });
    }
    if (!window.__clubSheetEscWired) {
      window.__clubSheetEscWired = true;
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const openSheet = document.getElementById('mobile-more-sheet');
          const openBackdrop = document.getElementById('mobile-sheet-backdrop');
          if (openSheet) openSheet.classList.remove('open');
          if (openBackdrop) openBackdrop.classList.remove('open');
        }
      });
    }
  }

  function renderNavbar() {
    const header = document.getElementById('site-header');
    if (!header) return;

    const currentPage = getCurrentPageName();
    const session = getSession();

    const navItems = [
      { href: 'index.html', label: 'الرئيسية' },
      { href: 'about.html', label: 'عن النادي' },
      { href: 'events.html', label: 'الفعاليات' },
      { href: 'members.html', label: 'الأعضاء' },
      { href: 'contact.html', label: 'تواصل معنا' }
    ];

    if (session) {
      if (session.isAdmin) {
        navItems.push({ href: 'dashboard.html', label: 'لوحة التحكم' });
      } else {
        navItems.push({ href: 'profile.html', label: 'ملفي' });
      }
    }

    const desktopLinksHTML = navItems
      .map((item) => {
        const isActive = currentPage === item.href ? 'active' : '';
        return `<li><a href="${item.href}" class="${isActive}">${item.label}</a></li>`;
      })
      .join('');

    const userChipHTML = session
      ? `
        <a href="${session.isAdmin ? 'dashboard.html' : 'profile.html'}" class="nav-user-chip" title="${escapeHTML(session.name)}">
          <span class="nav-user-avatar">${renderUserAvatarInner(session)}</span>
          <span class="nav-user-name">${escapeHTML(session.name)}</span>
        </a>
      `
      : '';

    const desktopActionsHTML = session
      ? `
        ${userChipHTML}
        <button type="button" id="logout-btn-desktop" class="btn btn-sm btn-outline-light">خروج</button>
      `
      : `
        <a href="login.html" class="btn btn-sm btn-action">تسجيل الدخول</a>
      `;

    const mobileHeaderActionHTML = session
      ? userChipHTML
      : `<a href="login.html" class="btn btn-sm btn-action">دخول</a>`;

    header.className = 'site-header';
    header.innerHTML = `
      <div class="container navbar">
        <a href="index.html" class="brand-wordmark">
          <img src="assets/images/vibe-club-logo.jpeg" alt="شعار Vibe Club" class="brand-logo-img" />
          <span>Vibe Club</span>
        </a>
        <ul class="nav-links" aria-label="التنقل الرئيسي">
          ${desktopLinksHTML}
        </ul>
        <div class="nav-actions">
          ${desktopActionsHTML}
        </div>
        <div class="mobile-header-action">
          ${mobileHeaderActionHTML}
        </div>
      </div>
    `;

    const desktopLogout = document.getElementById('logout-btn-desktop');
    if (desktopLogout) desktopLogout.addEventListener('click', handleNavbarLogout);

    ensureMobileAppShell(currentPage, session);
  }

  function renderFooter() {
    const footer = document.getElementById('site-footer');
    if (!footer) return;

    const year = new Date().getFullYear();
    footer.className = 'site-footer';
    footer.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <div class="footer-brand">
              <img src="assets/images/vibe-club-logo.jpeg" alt="شعار Vibe Club" class="footer-logo-img" />
              <p class="footer-title" style="margin-bottom:0;">Vibe Club</p>
            </div>
            <p class="footer-text">منصة طلابية لنادي Vibe Club بجامعة التكنولوجيا لتنظيم الورش والندوات والمسابقات وتيسير تسجيل الطلبة.</p>
          </div>
          <div>
            <p class="footer-title">روابط سريعة</p>
            <ul class="footer-links">
              <li><a href="index.html">الرئيسية</a></li>
              <li><a href="about.html">عن النادي</a></li>
              <li><a href="events.html">الفعاليات</a></li>
              <li><a href="members.html">الأعضاء</a></li>
              <li><a href="contact.html">تواصل معنا</a></li>
            </ul>
          </div>
          <div>
            <p class="footer-title">الحساب والإدارة</p>
            <ul class="footer-links">
              <li><a href="login.html">تسجيل الدخول</a></li>
              <li><a href="register.html">إنشاء حساب</a></li>
              <li><a href="profile.html">الملف الشخصي</a></li>
              <li><a href="dashboard.html">لوحة الإدارة</a></li>
            </ul>
          </div>
        </div>
        <div class="footer-bottom">
          <span>جميع الحقوق محفوظة &copy; <span class="tabular-nums">${year}</span> Vibe Club</span>
          <span>بوابة الأنشطة الطلابية — جامعة التكنولوجيا</span>
        </div>
      </div>
    `;
  }

  const TECH_UNIVERSITY_COLLEGES = {
    'كلية تكنولوجيا الصناعة والطاقة': [
      'تكنولوجيا المعلومات (IT)',
      'تكنولوجيا الميكاترونكس',
      'تكنولوجيا الأوتوترونكس',
      'تكنولوجيا الطاقة الجديدة والمتجددة',
      'تكنولوجيا السكك الحديدية',
      'تكنولوجيا الغزل والنسيج',
      'تكنولوجيا الصناعات الغذائية',
      'تكنولوجيا إنتاج ومعالجة ونقل البترول',
      'تكنولوجيا الأجهزة الكهربائية والإلكترونية',
      'تكنولوجيا التبريد والتكييف',
      'تكنولوجيا الجرارات والمعدات الزراعية'
    ],
    'كلية تكنولوجيا العلوم الصحية التطبيقية': [
      'تكنولوجيا الصناعات الدوائية',
      'تكنولوجيا إدارة المعلوماتية الصحية',
      'تكنولوجيا تركيبات الأسنان',
      'تكنولوجيا الأطراف الصناعية والأجهزة التعويضية',
      'تكنولوجيا الرعاية الصحية والتمريض'
    ],
    'كلية تكنولوجيا الخدمات الفندقية والسياحية': [
      'تكنولوجيا الخدمات الفندقية',
      'تكنولوجيا السفر والسياحة',
      'تكنولوجيا الأغذية والمشروبات',
      'تكنولوجيا الإرشاد السياحي'
    ]
  };

  function populateCollegeDepartmentSelects(
    collegeSelect,
    departmentSelect,
    initialCollege = '',
    initialDepartment = ''
  ) {
    if (!collegeSelect || !departmentSelect) return;

    const colleges = Object.keys(TECH_UNIVERSITY_COLLEGES);
    collegeSelect.innerHTML =
      '<option value="">اختر الكلية...</option>' +
      colleges
        .map((college) => `<option value="${escapeHTML(college)}">${escapeHTML(college)}</option>`)
        .join('');

    function syncDepartments(selectedCollege, targetDept = '') {
      const departments = TECH_UNIVERSITY_COLLEGES[selectedCollege] || [];
      if (departments.length === 0) {
        departmentSelect.innerHTML = '<option value="">اختر الكلية أولاً...</option>';
        departmentSelect.disabled = true;
        return;
      }
      departmentSelect.disabled = false;
      departmentSelect.innerHTML =
        '<option value="">اختر القسم / البرنامج...</option>' +
        departments
          .map((dept) => `<option value="${escapeHTML(dept)}">${escapeHTML(dept)}</option>`)
          .join('');
      if (targetDept && departments.includes(targetDept)) {
        departmentSelect.value = targetDept;
      }
    }

    collegeSelect.addEventListener('change', () => {
      syncDepartments(collegeSelect.value);
    });

    if (initialCollege && colleges.includes(initialCollege)) {
      collegeSelect.value = initialCollege;
      syncDepartments(initialCollege, initialDepartment);
    } else {
      syncDepartments('');
    }
  }

  window.addEventListener('club-auth-changed', (event) => {
    setSessionCache(event.detail);
    renderNavbar();
  });

  document.addEventListener('DOMContentLoaded', async () => {
    renderNavbar();
    renderFooter();
    try {
      const fb = await waitForClubFirebase();
      setSessionCache(fb.getSession());
      renderNavbar();
    } catch (err) {
      console.error(err);
    }
  });

  window.ClubPortal = {
    TECH_UNIVERSITY_COLLEGES,
    escapeHTML,
    getQueryParam,
    getDateMillis,
    formatDateArabic,
    getSession,
    setSessionCache,
    waitForClubFirebase,
    showAlert,
    renderMediaFallbackHTML,
    populateCollegeDepartmentSelects,
    renderNavbar
  };
})();
