/**
 * main.js — Shared layout (Navbar & Footer), localStorage helpers, and common utilities
 */
(function () {
  'use strict';

  const STORAGE_KEYS = {
    USERS: 'club_users',
    SESSION: 'club_session',
    EVENTS: 'club_events',
    REGISTRATIONS: 'club_registrations',
    NEWS: 'club_news',
    MESSAGES: 'club_messages'
  };

  function readStorage(key, fallback = []) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      const parsed = JSON.parse(raw);
      return parsed === null ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  function writeStorage(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function generateId(prefix = 'id') {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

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

  function formatDateArabic(dateString, includeTime = true) {
    if (!dateString) return 'غير محدد';
    const date = new Date(dateString);
    if (Number.isNaN(date.getTime())) return escapeHTML(dateString);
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

  function getSession() {
    const session = readStorage(STORAGE_KEYS.SESSION, null);
    if (!session || typeof session !== 'object' || !session.id) return null;
    return session;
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

  function handleNavbarLogout() {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    window.location.href = 'login.html';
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
      navItems.push({ href: 'profile.html', label: 'ملفي' });
      if (session.isAdmin) {
        navItems.push({ href: 'dashboard.html', label: 'لوحة التحكم' });
      }
    }

    const desktopLinksHTML = navItems
      .map((item) => {
        const isActive = currentPage === item.href ? 'active' : '';
        return `<li><a href="${item.href}" class="${isActive}">${item.label}</a></li>`;
      })
      .join('');

    const desktopActionsHTML = session
      ? `
        <span class="nav-user-label">${escapeHTML(session.name)}</span>
        <button type="button" id="logout-btn-desktop" class="btn btn-sm btn-outline-light">تسجيل الخروج</button>
      `
      : `
        <a href="login.html" class="btn btn-sm btn-action">تسجيل الدخول</a>
      `;

    const mobileLinksHTML = navItems
      .map((item) => {
        const isActive = currentPage === item.href ? 'active' : '';
        return `<li><a href="${item.href}" class="${isActive}">${item.label}</a></li>`;
      })
      .join('');

    const mobileActionsHTML = session
      ? `<li><button type="button" id="logout-btn-mobile" class="btn btn-action" style="margin-top:0.5rem;">تسجيل الخروج</button></li>`
      : `
        <li><a href="login.html">تسجيل الدخول</a></li>
        <li><a href="register.html" class="btn btn-action" style="text-align:center;margin-top:0.5rem;">انضم للنادي</a></li>
      `;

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
        <button
          type="button"
          class="nav-toggle"
          id="nav-toggle-btn"
          aria-expanded="false"
          aria-controls="mobile-nav-drawer"
          aria-label="فتح قائمة التنقل"
        >☰</button>
      </div>
      <div class="mobile-drawer" id="mobile-nav-drawer">
        <ul class="mobile-nav-list">
          ${mobileLinksHTML}
          ${mobileActionsHTML}
        </ul>
      </div>
    `;

    const toggleBtn = document.getElementById('nav-toggle-btn');
    const drawer = document.getElementById('mobile-nav-drawer');
    if (toggleBtn && drawer) {
      toggleBtn.addEventListener('click', () => {
        const isOpen = drawer.classList.toggle('open');
        toggleBtn.setAttribute('aria-expanded', String(isOpen));
      });
    }

    const desktopLogout = document.getElementById('logout-btn-desktop');
    const mobileLogout = document.getElementById('logout-btn-mobile');
    if (desktopLogout) desktopLogout.addEventListener('click', handleNavbarLogout);
    if (mobileLogout) mobileLogout.addEventListener('click', handleNavbarLogout);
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

  document.addEventListener('DOMContentLoaded', () => {
    renderNavbar();
    renderFooter();
  });

  window.ClubPortal = {
    STORAGE_KEYS,
    TECH_UNIVERSITY_COLLEGES,
    readStorage,
    writeStorage,
    generateId,
    escapeHTML,
    getQueryParam,
    formatDateArabic,
    getSession,
    showAlert,
    renderMediaFallbackHTML,
    populateCollegeDepartmentSelects,
    renderNavbar
  };
})();
