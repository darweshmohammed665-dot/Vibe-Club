/**
 * auth.js — Firebase Auth (Google, Apple, Email/Password), verification, guards, profile & members
 */
(function () {
  'use strict';

  const {
    TECH_UNIVERSITY_COLLEGES,
    escapeHTML,
    getDateMillis,
    formatDateArabic,
    getSession,
    setSessionCache,
    waitForClubFirebase,
    showAlert,
    populateCollegeDepartmentSelects,
    renderNavbar
  } = window.ClubPortal;

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  function mapAuthError(err, providerLabel = '') {
    const code = err?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      return 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
    }
    if (code === 'auth/popup-blocked') {
      return 'قام المتصفح بحظر النافذة المنبثقة. يرجى السماح بالنوافذ المنبثقة والمحاولة مجدداً.';
    }
    if (code === 'auth/operation-not-allowed') {
      if (providerLabel) {
        return `مزود تسجيل الدخول (${providerLabel}) غير مفعّل بعد في Firebase Console. يرجى تفعيله من تبويب Authentication > Sign-in method.`;
      }
      return 'تسجيل الدخول بالبريد وكلمة المرور غير مفعّل بعد في Firebase Console. يرجى تفعيل Email/Password من Authentication > Sign-in method، أو استخدم تسجيل الدخول عبر Google.';
    }
    if (code === 'auth/unauthorized-domain') {
      return 'هذا النطاق غير مضاف إلى النطاقات المصرح بها في إعدادات Firebase Authentication.';
    }
    if (code === 'auth/email-already-in-use') {
      return 'هذا البريد الإلكتروني مسجل مسبقاً. يرجى تسجيل الدخول بدلاً من ذلك.';
    }
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
      return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
    }
    if (code === 'auth/weak-password') {
      return 'كلمة المرور ضعيفة جداً. يجب أن تكون 8 أحرف على الأقل.';
    }
    if (code === 'auth/account-exists-with-different-credential') {
      return 'يوجد حساب مسجل بنفس البريد الإلكتروني عبر مزود دخول مختلف.';
    }
    if (code === 'auth/too-many-requests') {
      return 'تم تجاوز الحد المسموح من المحاولات مؤقتاً. يرجى الانتظار قليلاً ثم المحاولة.';
    }
    return err instanceof Error && err.message ? err.message : 'حدث خطأ غير متوقع أثناء المصادقة.';
  }

  function completeRedirect(session, preferredRoleMode = 'auto', alertBox = null) {
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get('redirect');
    if (redirect && /^[a-zA-Z0-9_-]+\.html(\?[a-zA-Z0-9_=&%-]+)?$/.test(redirect)) {
      window.location.href = redirect;
      return;
    }

    if (preferredRoleMode === 'student') {
      window.location.href = 'profile.html';
      return;
    }

    if (preferredRoleMode === 'admin') {
      if (session && session.isAdmin) {
        window.location.href = 'dashboard.html';
        return;
      }
      if (alertBox) {
        alertBox.innerHTML = `
          <div class="alert alert-error" role="status" style="display:flex;flex-direction:column;gap:0.65rem;">
            <span>تم تسجيل الدخول بنجاح، ولكن هذا الحساب مسجل بصلاحية "${escapeHTML(session?.accountType || 'طالب')}" وليس معتمداً كأدمن/مشرف بعد.</span>
            <div style="display:flex;flex-wrap:wrap;gap:0.6rem;">
              <a href="profile.html" class="btn btn-sm btn-primary">المتابعة لحسابي كطالب</a>
            </div>
          </div>
        `;
        return;
      }
    }

    if (session && session.isAdmin) {
      window.location.href = 'dashboard.html';
    } else {
      window.location.href = 'profile.html';
    }
  }

  function renderVerificationActions(container, fb, user, onVerifiedSuccess) {
    if (!container || !user) return;
    container.innerHTML = `
      <div class="alert alert-success" role="status" style="display:flex;flex-direction:column;gap:0.75rem;">
        <p style="margin:0;">
          تم إرسال رابط تفعيل إلى بريدك الإلكتروني (<strong>${escapeHTML(user.email || '')}</strong>).
          افتح الرابط في بريدك ثم اضغط على زر التحقق للمتابعة.
        </p>
        <div style="display:flex;flex-wrap:wrap;gap:0.65rem;">
          <button type="button" id="check-verified-btn" class="btn btn-sm btn-primary">لقد قمت بتفعيل البريد — متابعة</button>
          <button type="button" id="resend-verified-btn" class="btn btn-sm btn-outline">إعادة إرسال رابط التفعيل</button>
        </div>
      </div>
    `;

    const checkBtn = document.getElementById('check-verified-btn');
    const resendBtn = document.getElementById('resend-verified-btn');

    if (checkBtn) {
      checkBtn.addEventListener('click', async () => {
        checkBtn.disabled = true;
        try {
          const session = await fb.refreshSession();
          setSessionCache(session);
          renderNavbar();
          if (fb.auth.currentUser && fb.auth.currentUser.emailVerified) {
            if (typeof onVerifiedSuccess === 'function') {
              onVerifiedSuccess(session);
            } else {
              completeRedirect(session);
            }
          } else {
            showAlert(container, 'لم يتم تفعيل البريد الإلكتروني بعد. افتح الرسالة في بريدك واضغط رابط التفعيل أولاً.', 'error');
          }
        } catch (err) {
          showAlert(container, mapAuthError(err), 'error');
        } finally {
          if (checkBtn) checkBtn.disabled = false;
        }
      });
    }

    if (resendBtn) {
      resendBtn.addEventListener('click', async () => {
        resendBtn.disabled = true;
        try {
          if (fb.auth.currentUser) {
            await fb.authFns.sendEmailVerification(fb.auth.currentUser);
          }
          showAlert(container, 'تمت إعادة إرسال رابط التفعيل إلى بريدك الإلكتروني.', 'success');
        } catch (err) {
          showAlert(container, mapAuthError(err), 'error');
        } finally {
          if (resendBtn) resendBtn.disabled = false;
        }
      });
    }
  }

  function initOAuthButtons(fb, alertBox, getRegistrationExtras, getPreferredRoleMode) {
    const googleBtn = document.getElementById('google-login-btn');
    const appleBtn = document.getElementById('apple-login-btn');
    if (!googleBtn && !appleBtn) return;

    async function launchProvider(providerName) {
      showAlert(alertBox, '');
      const { signInWithPopup, GoogleAuthProvider, OAuthProvider, sendEmailVerification } = fb.authFns;

      let provider;
      if (providerName === 'google') {
        provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
      } else {
        provider = new OAuthProvider('apple.com');
        provider.addScope('email');
        provider.addScope('name');
      }

      try {
        const cred = await signInWithPopup(fb.auth, provider);
        const extras = typeof getRegistrationExtras === 'function' ? getRegistrationExtras() : {};
        const roleMode = typeof getPreferredRoleMode === 'function' ? getPreferredRoleMode() : 'auto';

        if (!cred.user.emailVerified) {
          try {
            sessionStorage.setItem(
              `pending_profile_${cred.user.uid}`,
              JSON.stringify({
                ...extras,
                authProvider: providerName,
                email: cred.user.email || '',
                name: cred.user.displayName || ''
              })
            );
            await sendEmailVerification(cred.user);
          } catch {
            // Ignore secondary email trigger failure
          }
          renderVerificationActions(alertBox, fb, cred.user, (session) => {
            completeRedirect(session, roleMode, alertBox);
          });
          return;
        }

        const session = await fb.refreshSession({
          ...extras,
          authProvider: providerName
        });
        setSessionCache(session);
        renderNavbar();
        completeRedirect(session, roleMode, alertBox);
      } catch (err) {
        showAlert(alertBox, mapAuthError(err, providerName === 'google' ? 'Google' : 'Apple'), 'error');
      }
    }

    if (googleBtn) {
      googleBtn.addEventListener('click', () => launchProvider('google'));
    }
    if (appleBtn) {
      appleBtn.addEventListener('click', () => launchProvider('apple'));
    }
  }

  function enforcePageGuards(fb) {
    const page = window.location.pathname.split('/').pop() || 'index.html';
    const session = fb.getSession();
    const isVerifiedSession = Boolean(session && session.uid && session.emailVerified);

    if (page === 'profile.html') {
      if (!isVerifiedSession) {
        window.location.replace('login.html?redirect=profile.html');
        return false;
      }
      return true;
    }

    if (page === 'dashboard.html' || page === 'add-event.html') {
      if (!isVerifiedSession) {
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

  function initLoginPage(fb) {
    const form = document.getElementById('login-form');
    if (!form) return;

    const alertBox = document.getElementById('login-alert');
    const emailInput = document.getElementById('login-email');
    const passwordInput = document.getElementById('login-password');
    const emailErr = document.getElementById('login-email-error');
    const passErr = document.getElementById('login-password-error');

    function getLoginRoleMode() {
      const checked = form.querySelector('input[name="login-role-mode"]:checked');
      return checked ? checked.value : 'student';
    }

    initOAuthButtons(fb, alertBox, null, getLoginRoleMode);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      emailErr.textContent = '';
      passErr.textContent = '';

      const email = emailInput.value.trim().toLowerCase();
      const password = passwordInput.value;
      const roleMode = getLoginRoleMode();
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

      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const cred = await fb.authFns.signInWithEmailAndPassword(fb.auth, email, password);
        if (!cred.user.emailVerified) {
          renderVerificationActions(alertBox, fb, cred.user, (session) => {
            completeRedirect(session, roleMode, alertBox);
          });
          return;
        }
        const session = await fb.refreshSession();
        setSessionCache(session);
        renderNavbar();
        completeRedirect(session, roleMode, alertBox);
      } catch (err) {
        showAlert(alertBox, mapAuthError(err), 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function initRegisterPage(fb) {
    const form = document.getElementById('register-form');
    if (!form) return;

    const alertBox = document.getElementById('register-alert');
    const nameInput = document.getElementById('reg-name');
    const emailInput = document.getElementById('reg-email');
    const passwordInput = document.getElementById('reg-password');
    const confirmInput = document.getElementById('reg-confirm');
    const roleRadios = form.querySelectorAll('input[name="reg-account-role"]');
    const adminRoleNote = document.getElementById('reg-admin-role-note');
    const collegeSelect = document.getElementById('reg-college');
    const departmentSelect = document.getElementById('reg-department');

    const nameErr = document.getElementById('reg-name-error');
    const emailErr = document.getElementById('reg-email-error');
    const collegeErr = document.getElementById('reg-college-error');
    const deptErr = document.getElementById('reg-department-error');
    const passErr = document.getElementById('reg-password-error');
    const confirmErr = document.getElementById('reg-confirm-error');

    const strengthBar = document.getElementById('password-strength-bar');
    const strengthText = document.getElementById('password-strength-text');

    function getSelectedRoleChoice() {
      const checked = form.querySelector('input[name="reg-account-role"]:checked');
      return checked ? checked.value : 'طالب';
    }

    function getAccountTypeForRole(roleVal) {
      return roleVal === 'طالب' ? 'طالب' : 'عضو نادي';
    }

    function getPreferredModeForRole(roleVal) {
      return roleVal === 'مشرف' ? 'admin' : 'student';
    }

    function syncRoleNote() {
      if (!adminRoleNote) return;
      adminRoleNote.style.display = getSelectedRoleChoice() === 'مشرف' ? 'block' : 'none';
    }

    roleRadios.forEach((radio) => radio.addEventListener('change', syncRoleNote));
    syncRoleNote();

    populateCollegeDepartmentSelects(collegeSelect, departmentSelect);

    initOAuthButtons(
      fb,
      alertBox,
      () => ({
        accountType: getAccountTypeForRole(getSelectedRoleChoice()),
        college: collegeSelect ? collegeSelect.value : '',
        department: departmentSelect ? departmentSelect.value : ''
      }),
      () => getPreferredModeForRole(getSelectedRoleChoice())
    );

    if (passwordInput && strengthBar && strengthText) {
      passwordInput.addEventListener('input', () => {
        const res = evaluatePasswordStrength(passwordInput.value);
        strengthBar.className = `strength-bar ${res.level}`.trim();
        strengthText.textContent = res.label;
      });
    }

    form.addEventListener('submit', async (e) => {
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
      const selectedRole = getSelectedRoleChoice();
      const accountType = getAccountTypeForRole(selectedRole);
      const preferredMode = getPreferredModeForRole(selectedRole);
      const college = collegeSelect ? collegeSelect.value : '';
      const department = departmentSelect ? departmentSelect.value : '';
      const faculty = college && department ? `${college} — ${department}` : college;

      let valid = true;

      if (name.length < 3 || name.length > 120) {
        nameErr.textContent = 'يرجى إدخال الاسم الكامل (بين 3 و120 حرفاً).';
        valid = false;
      }
      if (!EMAIL_REGEX.test(email) || email.length > 160) {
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

      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const { createUserWithEmailAndPassword, updateProfile, sendEmailVerification } = fb.authFns;
        const cred = await createUserWithEmailAndPassword(fb.auth, email, password);

        await updateProfile(cred.user, { displayName: name });
        try {
          sessionStorage.setItem(
            `pending_profile_${cred.user.uid}`,
            JSON.stringify({
              name,
              email,
              accountType,
              college,
              department,
              faculty,
              authProvider: 'local'
            })
          );
        } catch {
          // Ignore sessionStorage failures
        }

        await sendEmailVerification(cred.user);
        renderVerificationActions(alertBox, fb, cred.user, (session) => {
          completeRedirect(session, preferredMode, alertBox);
        });
      } catch (err) {
        showAlert(alertBox, mapAuthError(err), 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  async function initProfilePage(fb) {
    const profileRoot = document.getElementById('profile-info-container');
    const regListRoot = document.getElementById('profile-registrations-container');
    if (!profileRoot || !regListRoot) return;

    const session = fb.getSession();
    if (!session || !session.emailVerified) return;

    const {
      collection,
      doc,
      getDocs,
      writeBatch,
      runTransaction,
      query,
      where,
      limit,
      serverTimestamp
    } = fb.firestoreFns;

    async function renderProfileCard() {
      const currentSession = fb.getSession() || session;
      const providerLabel =
        currentSession.authProvider === 'google'
          ? 'Google'
          : currentSession.authProvider === 'apple'
            ? 'Apple'
            : '';

      profileRoot.innerHTML = `
        <div class="card">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;">
            <div>
              <h2>${escapeHTML(currentSession.name)}</h2>
              <p class="meta-line" style="margin-top:0.35rem;">
                <span>${escapeHTML(currentSession.email)}</span>
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>${escapeHTML(currentSession.accountType)}</span>
                ${providerLabel ? `<span class="meta-sep" aria-hidden="true">·</span><span>دخول عبر ${providerLabel}</span>` : ''}
              </p>
              ${
                currentSession.college || currentSession.faculty
                  ? `<p class="text-muted" style="margin-top:0.35rem;font-size:0.93rem;">${escapeHTML(currentSession.faculty || currentSession.college)}</p>`
                  : `<p class="text-muted" style="margin-top:0.35rem;font-size:0.9rem;">لم يتم تحديد الكلية والقسم بعد — يمكنك اختيارهما أدناه.</p>`
              }
            </div>
            <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
              ${currentSession.isAdmin ? '<span class="badge-important">مشرف النادي</span><a href="dashboard.html" class="btn btn-sm btn-primary">لوحة التحكم</a>' : ''}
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
            <button type="submit" id="save-academic-btn" class="btn btn-sm btn-primary" style="margin-top:0.5rem;">حفظ الكلية والقسم</button>
          </form>
        </div>
      `;

      const logoutBtn = document.getElementById('profile-logout-btn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
          await fb.authFns.signOut(fb.auth);
          setSessionCache(null);
          window.location.href = 'login.html';
        });
      }

      const pCollege = document.getElementById('profile-college');
      const pDept = document.getElementById('profile-department');
      const pForm = document.getElementById('profile-academic-form');
      const pAlert = document.getElementById('profile-academic-alert');
      const saveBtn = document.getElementById('save-academic-btn');

      populateCollegeDepartmentSelects(
        pCollege,
        pDept,
        currentSession.college || '',
        currentSession.department || ''
      );

      if (pForm) {
        pForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          const college = pCollege.value.slice(0, 140);
          const department = pDept.value.slice(0, 140);
          if (!college || !department) {
            showAlert(pAlert, 'يرجى اختيار الكلية والقسم معاً.', 'error');
            return;
          }
          const faculty = `${college} — ${department}`.slice(0, 280);
          if (saveBtn) saveBtn.disabled = true;

          const uid = currentSession.uid;
          try {
            const batch = writeBatch(fb.db);
            batch.update(doc(fb.db, 'users', uid), {
              college,
              department,
              faculty,
              updatedAt: serverTimestamp()
            });
            batch.update(doc(fb.db, 'members_public', uid), {
              college,
              department,
              updatedAt: serverTimestamp()
            });
            await batch.commit();

            const updated = await fb.refreshSession();
            setSessionCache(updated);
            await renderProfileCard();
            const newAlert = document.getElementById('profile-academic-alert');
            showAlert(newAlert, 'تم تحديث بيانات الكلية والقسم بنجاح.', 'success');
          } catch (error) {
            try {
              fb.handleFirestoreError(error, fb.OperationType.UPDATE, `users/${uid}`);
            } catch {
              showAlert(pAlert, 'تعذر حفظ التحديثات في قاعدة البيانات.', 'error');
            }
          } finally {
            if (saveBtn) saveBtn.disabled = false;
          }
        });
      }
    }

    async function renderUserRegistrations() {
      regListRoot.innerHTML = '<p class="text-muted">جاري تحميل فعالياتك المسجلة...</p>';

      let userRegs = [];
      let events = [];

      try {
        const regQ = query(
          collection(fb.db, 'registrations'),
          where('userId', '==', session.uid),
          limit(50)
        );
        const regSnap = await getDocs(regQ);
        userRegs = regSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.LIST, 'registrations');
        } catch {
          regListRoot.innerHTML = '<div class="alert alert-error">تعذر تحميل الفعاليات المسجلة حالياً. تأكد من تفعيل قاعدة بيانات Firestore في المشروع.</div>';
          return;
        }
      }

      try {
        const evSnap = await getDocs(query(collection(fb.db, 'events'), limit(100)));
        events = evSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.LIST, 'events');
        } catch {
          events = [];
        }
      }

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

      const sortedRegs = [...userRegs].sort(
        (a, b) => getDateMillis(b.createdAt) - getDateMillis(a.createdAt)
      );

      const cardsHTML = sortedRegs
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
                <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                  ${reg.seatCode ? `<span class="badge-important mono-num">المقعد ${escapeHTML(reg.seatCode)}</span>` : ''}
                  <span class="${statusClass}">${escapeHTML(reg.status)}</span>
                </div>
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
        btn.addEventListener('click', async () => {
          const regId = btn.getAttribute('data-reg-id');
          if (!regId) return;
          btn.disabled = true;
          try {
            await runTransaction(fb.db, async (tx) => {
              const regRef = doc(fb.db, 'registrations', regId);
              const regSnap = await tx.get(regRef);
              if (!regSnap.exists()) return;
              const regData = regSnap.data();

              if (regData.eventId) {
                const evRef = doc(fb.db, 'events', regData.eventId);
                const evSnap = await tx.get(evRef);
                if (evSnap.exists() && regData.status !== 'مرفوض') {
                  const curCount = Number(evSnap.data().registeredCount) || 0;
                  tx.update(evRef, {
                    registeredCount: Math.max(0, curCount - 1),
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
            await renderUserRegistrations();
          } catch (error) {
            btn.disabled = false;
            fb.handleFirestoreError(error, fb.OperationType.DELETE, `registrations/${regId}`);
          }
        });
      });
    }

    await renderProfileCard();
    await renderUserRegistrations();
  }

  async function initMembersPage(fb) {
    const container = document.getElementById('members-list-container');
    if (!container) return;

    const searchInput = document.getElementById('members-search');
    const collegeFilterSelect = document.getElementById('members-college-filter');
    const filterButtons = document.querySelectorAll('[data-member-filter]');
    let currentFilter = 'الكل';
    let cachedMembers = [];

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
      const queryText = searchInput ? searchInput.value.trim().toLowerCase() : '';
      const selectedCollege = collegeFilterSelect ? collegeFilterSelect.value : 'الكل';

      if (cachedMembers.length === 0) {
        container.innerHTML = `
          <div class="empty-state">
            <h3>لا يوجد أعضاء مسجلون بعد</h3>
            <p>بوابة النادي بدأت للتو. كن أول المنضمين وسجل حسابك للانضمام إلى قائمة الأعضاء.</p>
            <a href="register.html" class="btn btn-action">انضم للنادي</a>
          </div>
        `;
        return;
      }

      const filtered = cachedMembers.filter((user) => {
        const matchesType = currentFilter === 'الكل' || user.accountType === currentFilter;
        const matchesCollege = selectedCollege === 'الكل' || user.college === selectedCollege;
        const matchesQuery =
          !queryText ||
          (user.name && user.name.toLowerCase().includes(queryText)) ||
          (user.college && user.college.toLowerCase().includes(queryText)) ||
          (user.department && user.department.toLowerCase().includes(queryText));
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
                <span class="badge-purple">${escapeHTML(member.accountType)}</span>
              </div>
              <p class="meta-line">
                ${member.college ? `<span>${escapeHTML(member.college)}</span>` : '<span>جامعة التكنولوجيا</span>'}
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

    container.innerHTML = '<p class="text-muted">جاري تحميل قائمة الأعضاء...</p>';
    try {
      const { collection, getDocs, query, limit } = fb.firestoreFns;
      const snap = await getDocs(query(collection(fb.db, 'members_public'), limit(100)));
      cachedMembers = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => getDateMillis(b.createdAt) - getDateMillis(a.createdAt));
      renderMembers();
    } catch (error) {
      try {
        fb.handleFirestoreError(error, fb.OperationType.LIST, 'members_public');
      } catch {
        container.innerHTML = '<div class="alert alert-error">تعذر تحميل قائمة الأعضاء حالياً.</div>';
      }
    }
  }

  function initContactPage(fb) {
    const form = document.getElementById('contact-form');
    if (!form) return;

    const alertBox = document.getElementById('contact-alert');
    const nameInput = document.getElementById('contact-name');
    const emailInput = document.getElementById('contact-email');
    const messageInput = document.getElementById('contact-message');

    const nameErr = document.getElementById('contact-name-error');
    const emailErr = document.getElementById('contact-email-error');
    const msgErr = document.getElementById('contact-message-error');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showAlert(alertBox, '');
      nameErr.textContent = '';
      emailErr.textContent = '';
      msgErr.textContent = '';

      const name = nameInput.value.trim();
      const email = emailInput.value.trim();
      const message = messageInput.value.trim();
      let valid = true;

      if (name.length < 2 || name.length > 120) {
        nameErr.textContent = 'يرجى إدخال الاسم (بين 2 و120 حرفاً).';
        valid = false;
      }
      if (!EMAIL_REGEX.test(email) || email.length > 160) {
        emailErr.textContent = 'يرجى إدخال بريد إلكتروني صحيح.';
        valid = false;
      }
      if (message.length < 10 || message.length > 2000) {
        msgErr.textContent = 'يرجى كتابة رسالة بين 10 و2000 حرف.';
        valid = false;
      }
      if (!valid) return;

      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      try {
        const { collection, doc, setDoc, serverTimestamp } = fb.firestoreFns;
        const msgRef = doc(collection(fb.db, 'contact_messages'));
        await setDoc(msgRef, {
          name,
          email,
          message,
          createdAt: serverTimestamp()
        });
        form.reset();
        showAlert(alertBox, 'تم إرسال رسالتك بنجاح! سيتواصل معك فريق النادي في أقرب وقت.', 'success');
      } catch (error) {
        try {
          fb.handleFirestoreError(error, fb.OperationType.CREATE, 'contact_messages');
        } catch {
          showAlert(alertBox, 'تعذر إرسال الرسالة حالياً. يرجى المحاولة مجدداً.', 'error');
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const fb = await waitForClubFirebase();
      const allowed = enforcePageGuards(fb);
      window.ClubAuthAllowed = allowed;
      initLoginPage(fb);
      initRegisterPage(fb);
      if (allowed) {
        await initProfilePage(fb);
      }
      await initMembersPage(fb);
      initContactPage(fb);
    } catch (err) {
      console.error('Firebase auth init error:', err);
    }
  });

  window.ClubAuth = {
    EMAIL_REGEX,
    evaluatePasswordStrength,
    enforcePageGuards
  };
})();
