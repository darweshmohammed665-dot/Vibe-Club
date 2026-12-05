/**
 * auth.js — Authentication (Email, Google & Apple OAuth), validation, password strength, guards, profile & members
 */
(function () {
  'use strict';

  const {
    STORAGE_KEYS,
    TECH_UNIVERSITY_COLLEGES,
    readStorage,
    writeStorage,
    generateId,
    escapeHTML,
    formatDateArabic,
    getSession,
    showAlert,
    populateCollegeDepartmentSelects,
    renderNavbar
  } = window.ClubPortal;

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function hashPassword(plain) {
    let hash = 2166136261;
    for (let i = 0; i < plain.length; i += 1) {
      hash ^= plain.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `h_${(hash >>> 0).toString(16)}_${plain.length}`;
  }

  function evaluatePasswordStrength(password) {
    if (!password) {
      return { level: '', label: '' };
    }
    let score = 0;
    if (password.length >= 8) score += 1;
    if (password.length >= 12) score += 1;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
    if (/\d/.test(password)) score += 1;
    if (/[^A-Za-z0-9\s]/.test(password)) score += 1;

    if (password.length < 8 || score <= 2) {
      return { level: 'weak', label: 'ضعيفة — استخدم 8 أحرف على الأقل مع أرقام ورموز' };
    }
    if (score <= 3) {
      return { level: 'medium', label: 'متوسطة — أضف أحرفاً كبيرة أو رموزاً لتقويتها' };
    }
    return { level: 'strong', label: 'قوية — كلمة مرور آمنة' };
  }

  function clearSession() {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
  }

  function saveSession(user) {
    const sessionData = {
      id: user.id,
      name: user.name,
      email: user.email,
      accountType: user.accountType,
      college: user.college || '',
      department: user.department || '',
      faculty: user.faculty || '',
      authProvider: user.authProvider || 'local',
      isAdmin: Boolean(user.isAdmin)
    };
    writeStorage(STORAGE_KEYS.SESSION, sessionData);
    return sessionData;
  }

  function completeRedirect(user) {
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get('redirect');
    if (redirect && /^[a-zA-Z0-9_-]+\.html$/.test(redirect)) {
      window.location.href = redirect;
    } else if (user.isAdmin) {
      window.location.href = 'dashboard.html';
    } else {
      window.location.href = 'profile.html';
    }
  }

  function initOAuthButtons(alertBox, getRegistrationExtras) {
    const googleBtn = document.getElementById('google-login-btn');
    const appleBtn = document.getElementById('apple-login-btn');
    if (!googleBtn && !appleBtn) return;

    let activeListener = false;

    function attachMessageListener() {
      if (activeListener) return;
      activeListener = true;

      window.addEventListener('message', (event) => {
        const origin = event.origin || '';
        const isTrustedOrigin =
          origin === window.location.origin ||
          origin.endsWith('.run.app') ||
          origin.includes('localhost') ||
          origin.includes('127.0.0.1');

        if (!isTrustedOrigin || !event.data || typeof event.data !== 'object') {
          return;
        }

        if (event.data.type === 'OAUTH_AUTH_ERROR') {
          showAlert(
            alertBox,
            event.data.message || 'تعذر إتمام تسجيل الدخول عبر المزود الخارجي.',
            'error'
          );
          return;
        }

        if (event.data.type === 'OAUTH_AUTH_SUCCESS' && event.data.profile) {
          const { name, email, providerId } = event.data.profile;
          const provider = event.data.provider || 'oauth';
          const normalizedEmail = String(email || '').trim().toLowerCase();
          if (!normalizedEmail) {
            showAlert(alertBox, 'لم يتم استلام البريد الإلكتروني من الحساب.', 'error');
            return;
          }

          const extras = typeof getRegistrationExtras === 'function' ? getRegistrationExtras() : {};
          const users = readStorage(STORAGE_KEYS.USERS, []);
          let user = users.find((u) => u.email.toLowerCase() === normalizedEmail);

          if (!user) {
            const college = extras.college || '';
            const department = extras.department || '';
            const faculty =
              college && department ? `${college} — ${department}` : college || department || '';

            user = {
              id: generateId('user'),
              name: name || normalizedEmail.split('@')[0],
              email: normalizedEmail,
              passwordHash: '',
              authProvider: provider,
              providerId: providerId || '',
              accountType: extras.accountType || 'طالب',
              college,
              department,
              faculty,
              isAdmin: Boolean(extras.isAdmin),
              createdAt: new Date().toISOString()
            };
            users.push(user);
            writeStorage(STORAGE_KEYS.USERS, users);
          }

          saveSession(user);
          renderNavbar();
          completeRedirect(user);
        }
      });
    }

    async function launchOAuth(provider) {
      showAlert(alertBox, '');
      if (window.location.protocol === 'file:') {
        showAlert(
          alertBox,
          'تسجيل الدخول عبر Google وApple يتطلب تشغيل البوابة عبر خادم الويب (http/https) وتهيئة مفاتيح OAuth.',
          'error'
        );
        return;
      }

      attachMessageListener();

      try {
        const resp = await fetch(`/api/auth/${provider}/url`);
        const data = await resp.json();
        if (!resp.ok || !data.url) {
          showAlert(
            alertBox,
            data.error || `تسجيل الدخول عبر ${provider === 'google' ? 'Google' : 'Apple'} غير مفعّل حالياً.`,
            'error'
          );
          return;
        }

        const popup = window.open(
          data.url,
          `${provider}_oauth_popup`,
          'width=560,height=680,scrollbars=yes,resizable=yes'
        );
        if (!popup) {
          showAlert(
            alertBox,
            'قام المتصفح بحظر النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة لهذا الموقع والمحاولة مجدداً.',
            'error'
          );
        }
      } catch {
        showAlert(
          alertBox,
          'تعذر الاتصال بخادم المصادقة. تأكد من تشغيل الخادم وإعداد بيانات OAuth.',
          'error'
        );
      }
    }

    if (googleBtn) {
      googleBtn.addEventListener('click', () => launchOAuth('google'));
    }
    if (appleBtn) {
      appleBtn.addEventListener('click', () => launchOAuth('apple'));
    }
  }

  function enforcePageGuards() {
    const page = window.location.pathname.split('/').pop() || 'index.html';
    const session = getSession();

    if (page === 'profile.html') {
      if (!session) {
        window.location.replace('login.html?redirect=profile.html');
        return false;
      }
      return true;
    }

    if (page === 'dashboard.html' || page === 'add-event.html') {
      if (!session) {
        window.location.replace(`login.html?redirect=${encodeURIComponent(page)}`);
        return false;
      }
      if (!session.isAdmin) {
        const protectedMain = document.getElementById('protected-content');
        if (protectedMain) {
          protectedMain.innerHTML = `
            <section class="section">
              <div class="container">
                <div class="empty-state">
                  <h2>غير مصرح بالوصول</h2>
                  <p>هذه الصفحة مخصصة لمشرفي النادي فقط. حسابك الحالي مسجل بصلاحية "${escapeHTML(session.accountType)}".</p>
                  <div class="hero-actions" style="justify-content:center;">
                    <a href="profile.html" class="btn btn-primary">الذهاب إلى ملفي الشخصي</a>
                    <a href="index.html" class="btn btn-outline">العودة للرئيسية</a>
                  </div>
                </div>
              </div>
            </section>
          `;
        }
        return false;
      }
      return true;
    }

    return true;
  }

  function initLoginPage() {
    const form = document.getElementById('login-form');
    if (!form) return;

    const alertBox = document.getElementById('login-alert');
    const emailInput = document.getElementById('login-email');
    const passwordInput = document.getElementById('login-password');
    const emailErr = document.getElementById('login-email-error');
    const passErr = document.getElementById('login-password-error');

    initOAuthButtons(alertBox);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      emailErr.textContent = '';
      passErr.textContent = '';

      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      let valid = true;

      if (!EMAIL_REGEX.test(email)) {
        emailErr.textContent = 'يرجى إدخال بريد إلكتروني بصيغة صحيحة.';
        valid = false;
      }
      if (password.length < 8) {
        passErr.textContent = 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.';
        valid = false;
      }
      if (!valid) return;

      const users = readStorage(STORAGE_KEYS.USERS, []);
      const existingByEmail = users.find((u) => u.email.toLowerCase() === email);
      if (existingByEmail && existingByEmail.authProvider && existingByEmail.authProvider !== 'local' && !existingByEmail.passwordHash) {
        showAlert(
          alertBox,
          `هذا الحساب مسجل عبر ${existingByEmail.authProvider === 'google' ? 'Google' : 'Apple'}. يرجى استخدام زر الدخول المناسب بالأسفل.`,
          'error'
        );
        return;
      }

      const hashed = hashPassword(password);
      const matched = users.find(
        (u) => u.email.toLowerCase() === email && u.passwordHash === hashed
      );

      if (!matched) {
        showAlert(alertBox, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.', 'error');
        return;
      }

      saveSession(matched);
      renderNavbar();
      completeRedirect(matched);
    });
  }

  function initRegisterPage() {
    const form = document.getElementById('register-form');
    if (!form) return;

    const alertBox = document.getElementById('register-alert');
    const nameInput = document.getElementById('reg-name');
    const emailInput = document.getElementById('reg-email');
    const passwordInput = document.getElementById('reg-password');
    const confirmInput = document.getElementById('reg-confirm');
    const accountTypeSelect = document.getElementById('reg-account-type');
    const collegeSelect = document.getElementById('reg-college');
    const departmentSelect = document.getElementById('reg-department');
    const adminOptionWrap = document.getElementById('admin-role-wrap');
    const adminCheckbox = document.getElementById('reg-is-admin');

    const nameErr = document.getElementById('reg-name-error');
    const emailErr = document.getElementById('reg-email-error');
    const collegeErr = document.getElementById('reg-college-error');
    const deptErr = document.getElementById('reg-department-error');
    const passErr = document.getElementById('reg-password-error');
    const confirmErr = document.getElementById('reg-confirm-error');

    const strengthBar = document.getElementById('password-strength-bar');
    const strengthText = document.getElementById('password-strength-text');

    populateCollegeDepartmentSelects(collegeSelect, departmentSelect);

    initOAuthButtons(alertBox, () => ({
      accountType: accountTypeSelect ? accountTypeSelect.value : 'طالب',
      college: collegeSelect ? collegeSelect.value : '',
      department: departmentSelect ? departmentSelect.value : '',
      isAdmin: Boolean(
        accountTypeSelect &&
          accountTypeSelect.value === 'عضو نادي' &&
          adminCheckbox &&
          adminCheckbox.checked
      )
    }));

    function updateAdminVisibility() {
      if (!adminOptionWrap || !accountTypeSelect) return;
      const isClubMember = accountTypeSelect.value === 'عضو نادي';
      adminOptionWrap.style.display = isClubMember ? 'flex' : 'none';
      if (!isClubMember && adminCheckbox) {
        adminCheckbox.checked = false;
      }
    }

    if (accountTypeSelect) {
      accountTypeSelect.addEventListener('change', updateAdminVisibility);
      updateAdminVisibility();
    }

    if (passwordInput && strengthBar && strengthText) {
      passwordInput.addEventListener('input', () => {
        const res = evaluatePasswordStrength(passwordInput.value);
        strengthBar.className = `strength-bar ${res.level}`.trim();
        strengthText.textContent = res.label;
      });
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      nameErr.textContent = '';
      emailErr.textContent = '';
      if (collegeErr) collegeErr.textContent = '';
      if (deptErr) deptErr.textContent = '';
      passErr.textContent = '';
      confirmErr.textContent = '';

      const name = nameInput.value.trim();
      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      const confirm = confirmInput.value;
      const accountType = accountTypeSelect.value;
      const college = collegeSelect ? collegeSelect.value : '';
      const department = departmentSelect ? departmentSelect.value : '';
      const faculty = college && department ? `${college} — ${department}` : college;
      const isAdmin = accountType === 'عضو نادي' && adminCheckbox && adminCheckbox.checked;

      let valid = true;

      if (name.length < 3) {
        nameErr.textContent = 'يرجى إدخال الاسم الكامل (3 أحرف على الأقل).';
        valid = false;
      }
      if (!EMAIL_REGEX.test(email)) {
        emailErr.textContent = 'صيغة البريد الإلكتروني غير صحيحة.';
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
      if (password.length < 8) {
        passErr.textContent = 'كلمة المرور يجب أن لا تقل عن 8 أحرف.';
        valid = false;
      }
      if (password !== confirm) {
        confirmErr.textContent = 'كلمتا المرور غير متطابقتين.';
        valid = false;
      }
      if (!valid) return;

      const users = readStorage(STORAGE_KEYS.USERS, []);
      const duplicate = users.some((u) => u.email.toLowerCase() === email);
      if (duplicate) {
        emailErr.textContent = 'هذا البريد الإلكتروني مسجل مسبقاً. يرجى تسجيل الدخول.';
        showAlert(alertBox, 'لا يمكن إنشاء حساب ببريد إلكتروني مسجل مسبقاً.', 'error');
        return;
      }

      const newUser = {
        id: generateId('user'),
        name,
        email,
        passwordHash: hashPassword(password),
        authProvider: 'local',
        accountType,
        college,
        department,
        faculty,
        isAdmin,
        createdAt: new Date().toISOString()
      };

      users.push(newUser);
      writeStorage(STORAGE_KEYS.USERS, users);
      saveSession(newUser);
      renderNavbar();

      window.location.href = newUser.isAdmin ? 'dashboard.html' : 'profile.html';
    });
  }

  function initProfilePage() {
    const profileRoot = document.getElementById('profile-info-container');
    const regListRoot = document.getElementById('profile-registrations-container');
    if (!profileRoot || !regListRoot) return;

    const session = getSession();
    if (!session) return;

    function renderProfileCard() {
      const users = readStorage(STORAGE_KEYS.USERS, []);
      const currentSession = getSession() || session;
      const fullUser = users.find((u) => u.id === currentSession.id) || currentSession;

      const providerLabel =
        fullUser.authProvider === 'google'
          ? 'Google'
          : fullUser.authProvider === 'apple'
            ? 'Apple'
            : '';

      profileRoot.innerHTML = `
        <div class="card">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;">
            <div>
              <h2>${escapeHTML(fullUser.name)}</h2>
              <p class="meta-line" style="margin-top:0.35rem;">
                <span>${escapeHTML(fullUser.email)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(fullUser.accountType)}</span>
                ${providerLabel ? `<span class="meta-sep" aria-hidden="true">·</span><span>دخول عبر ${providerLabel}</span>` : ''}
              </p>
              ${
                fullUser.college || fullUser.faculty
                  ? `<p class="text-muted" style="margin-top:0.35rem;font-size:0.93rem;">${escapeHTML(fullUser.faculty || fullUser.college)}</p>`
                  : `<p class="text-muted" style="margin-top:0.35rem;font-size:0.9rem;">لم يتم تحديد الكلية والقسم بعد — يمكنك اختيارهما أدناه.</p>`
              }
            </div>
            <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
              ${fullUser.isAdmin ? '<span class="badge-important">مشرف النادي</span><a href="dashboard.html" class="btn btn-sm btn-primary">لوحة التحكم</a>' : ''}
              <button type="button" id="profile-logout-btn" class="btn btn-sm btn-outline">تسجيل الخروج</button>
            </div>
          </div>

          <form id="profile-academic-form" style="margin-top:1rem;padding-top:1rem;border-top:1px solid var(--border-navy);">
            <div id="profile-academic-alert"></div>
            <div class="form-row-2">
              <div class="form-group" style="margin-bottom:0.5rem;">
                <label for="profile-college">الكلية (جامعة التكنولوجيا)</label>
                <select id="profile-college" required></select>
              </div>
              <div class="form-group" style="margin-bottom:0.5rem;">
                <label for="profile-department">القسم / البرنامج</label>
                <select id="profile-department" required></select>
              </div>
            </div>
            <button type="submit" class="btn btn-sm btn-primary" style="margin-top:0.5rem;">حفظ الكلية والقسم</button>
          </form>
        </div>
      `;

      const logoutBtn = document.getElementById('profile-logout-btn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', () => {
          clearSession();
          window.location.href = 'login.html';
        });
      }

      const pCollege = document.getElementById('profile-college');
      const pDept = document.getElementById('profile-department');
      const pForm = document.getElementById('profile-academic-form');
      const pAlert = document.getElementById('profile-academic-alert');

      populateCollegeDepartmentSelects(
        pCollege,
        pDept,
        fullUser.college || '',
        fullUser.department || ''
      );

      if (pForm) {
        pForm.addEventListener('submit', (e) => {
          e.preventDefault();
          const college = pCollege.value;
          const department = pDept.value;
          if (!college || !department) {
            showAlert(pAlert, 'يرجى اختيار الكلية والقسم معاً.', 'error');
            return;
          }
          const faculty = `${college} — ${department}`;
          const currentUsers = readStorage(STORAGE_KEYS.USERS, []);
          const updatedUsers = currentUsers.map((u) =>
            u.id === fullUser.id ? { ...u, college, department, faculty } : u
          );
          writeStorage(STORAGE_KEYS.USERS, updatedUsers);
          saveSession({ ...fullUser, college, department, faculty });
          renderProfileCard();
          const newAlert = document.getElementById('profile-academic-alert');
          showAlert(newAlert, 'تم تحديث بيانات الكلية والقسم بنجاح.', 'success');
        });
      }
    }

    function renderUserRegistrations() {
      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
      const events = readStorage(STORAGE_KEYS.EVENTS, []);
      const userRegs = registrations.filter(
        (r) =>
          r.userId === session.id ||
          (r.studentEmail && r.studentEmail.toLowerCase() === session.email.toLowerCase())
      );

      if (userRegs.length === 0) {
        regListRoot.innerHTML = `
          <div class="empty-state">
            <h3>لم تسجل في أي فعالية بعد</h3>
            <p>تصفح الفعاليات القادمة واحجز مقعدك في الورش والندوات والمسابقات المتاحة.</p>
            <a href="events.html" class="btn btn-action">تصفح الفعاليات</a>
          </div>
        `;
        return;
      }

      const cardsHTML = userRegs
        .map((reg) => {
          const ev = events.find((item) => item.id === reg.eventId);
          const statusClass =
            reg.status === 'مقبول'
              ? 'badge-purple'
              : reg.status === 'مرفوض'
                ? 'badge-important'
                : 'badge-neutral';

          return `
            <article class="card">
              <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:0.75rem;">
                <h3>${escapeHTML(ev ? ev.name : reg.eventName)}</h3>
                <span class="${statusClass}">${escapeHTML(reg.status)}</span>
              </div>
              <p class="meta-line">
                <span>${ev ? escapeHTML(ev.type) : 'فعالية'}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${ev ? formatDateArabic(ev.date) : formatDateArabic(reg.createdAt)}</span>
                ${ev && ev.location ? `<span class="meta-sep" aria-hidden="true">·</span><span>${escapeHTML(ev.location)}</span>` : ''}
              </p>
              <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;margin-top:auto;padding-top:0.75rem;border-top:1px solid var(--border-navy);">
                ${ev ? `<a href="event-details.html?id=${encodeURIComponent(ev.id)}" class="btn btn-sm btn-outline">تفاصيل الفعالية</a>` : '<span></span>'}
                <button type="button" class="btn btn-sm btn-danger-outline cancel-reg-btn" data-reg-id="${escapeHTML(reg.id)}">
                  إلغاء التسجيل
                </button>
              </div>
            </article>
          `;
        })
        .join('');

      regListRoot.innerHTML = `<div class="grid-2">${cardsHTML}</div>`;

      regListRoot.querySelectorAll('.cancel-reg-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const regId = btn.getAttribute('data-reg-id');
          const allRegs = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
          const updated = allRegs.filter((r) => r.id !== regId);
          writeStorage(STORAGE_KEYS.REGISTRATIONS, updated);
          renderUserRegistrations();
        });
      });
    }

    renderProfileCard();
    renderUserRegistrations();
  }

  function initMembersPage() {
    const container = document.getElementById('members-list-container');
    if (!container) return;

    const searchInput = document.getElementById('members-search');
    const collegeFilterSelect = document.getElementById('members-college-filter');
    const filterButtons = document.querySelectorAll('[data-member-filter]');
    let currentFilter = 'الكل';

    if (collegeFilterSelect) {
      const colleges = Object.keys(TECH_UNIVERSITY_COLLEGES);
      collegeFilterSelect.innerHTML =
        '<option value="الكل">كل الكليات</option>' +
        colleges
          .map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`)
          .join('');
      collegeFilterSelect.addEventListener('change', renderMembers);
    }

    function renderMembers() {
      const users = readStorage(STORAGE_KEYS.USERS, []);
      const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const selectedCollege = collegeFilterSelect ? collegeFilterSelect.value : 'الكل';

      if (users.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <h3>لا يوجد أعضاء مسجلون بعد</h3>
            <p>بوابة النادي بدأت للتو. كن أول المنضمين وسجل حسابك للانضمام إلى قائمة الأعضاء.</p>
            <a href="register.html" class="btn btn-action">انضم للنادي</a>
          </div>
        `;
        return;
      }

      const filtered = users.filter((user) => {
        const matchesType = currentFilter === 'الكل' || user.accountType === currentFilter;
        const matchesCollege = selectedCollege === 'الكل' || user.college === selectedCollege;
        const matchesQuery =
          !query ||
          user.name.toLowerCase().includes(query) ||
          (user.faculty && user.faculty.toLowerCase().includes(query)) ||
          (user.department && user.department.toLowerCase().includes(query));
        return matchesType && matchesCollege && matchesQuery;
      });

      if (filtered.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد نتائج مطابقة</h3>
            <p>جرب تغيير كلمة البحث أو تصفية نوع الحساب أو الكلية.</p>
          </div>
        `;
        return;
      }

      const cardsHTML = filtered
        .map((member) => {
          return `
            <article class="card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;">
                <h3>${escapeHTML(member.name)}</h3>
                ${member.isAdmin ? '<span class="badge-important">مشرف</span>' : ''}
              </div>
              <p class="meta-line">
                <span>${escapeHTML(member.accountType)}</span>
                ${member.college ? `<span class="meta-sep" aria-hidden="true">·</span><span>${escapeHTML(member.college)}</span>` : ''}
              </p>
              ${member.department ? `<p class="text-muted" style="font-size:0.88rem;">القسم: ${escapeHTML(member.department)}</p>` : ''}
              <p class="text-muted" style="font-size:0.86rem;">
                تاريخ الانضمام: <span class="tabular-nums">${formatDateArabic(member.createdAt, false)}</span>
              </p>
            </article>
          `;
        })
        .join('');

      container.innerHTML = `<div class="grid-3">${cardsHTML}</div>`;
    }

    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        filterButtons.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        currentFilter = btn.getAttribute('data-member-filter') || 'الكل';
        renderMembers();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', renderMembers);
    }

    renderMembers();
  }

  function initContactPage() {
    const form = document.getElementById('contact-form');
    if (!form) return;

    const alertBox = document.getElementById('contact-alert');
    const nameInput = document.getElementById('contact-name');
    const emailInput = document.getElementById('contact-email');
    const messageInput = document.getElementById('contact-message');

    const nameErr = document.getElementById('contact-name-error');
    const emailErr = document.getElementById('contact-email-error');
    const msgErr = document.getElementById('contact-message-error');

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      nameErr.textContent = '';
      emailErr.textContent = '';
      msgErr.textContent = '';

      const name = nameInput.value.trim();
      const email = emailInput.value.trim();
      const message = messageInput.value.trim();
      let valid = true;

      if (name.length < 2) {
        nameErr.textContent = 'يرجى إدخال الاسم.';
        valid = false;
      }
      if (!EMAIL_REGEX.test(email)) {
        emailErr.textContent = 'يرجى إدخال بريد إلكتروني صحيح.';
        valid = false;
      }
      if (message.length < 10) {
        msgErr.textContent = 'يرجى كتابة رسالة لا تقل عن 10 أحرف.';
        valid = false;
      }
      if (!valid) return;

      const messages = readStorage(STORAGE_KEYS.MESSAGES, []);
      messages.push({
        id: generateId('msg'),
        name,
        email,
        message,
        createdAt: new Date().toISOString()
      });
      writeStorage(STORAGE_KEYS.MESSAGES, messages);

      form.reset();
      showAlert(alertBox, 'تم إرسال رسالتك بنجاح! سيتواصل معك فريق النادي في أقرب وقت.', 'success');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const allowed = enforcePageGuards();
    window.ClubAuthAllowed = allowed;
    initLoginPage();
    initRegisterPage();
    if (allowed) {
      initProfilePage();
    }
    initMembersPage();
    initContactPage();
  });

  window.ClubAuth = {
    EMAIL_REGEX,
    evaluatePasswordStrength,
    enforcePageGuards
  };
})();
