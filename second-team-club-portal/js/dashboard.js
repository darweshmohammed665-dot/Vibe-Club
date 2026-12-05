/**
 * dashboard.js — Admin dashboard live metrics, registration approval/rejection, news publishing, and adding events
 */
(function () {
  'use strict';

  const {
    STORAGE_KEYS,
    readStorage,
    writeStorage,
    generateId,
    escapeHTML,
    formatDateArabic,
    getSession,
    showAlert
  } = window.ClubPortal;

  const { getUpcomingEvents } = window.ClubEvents;

  function initDashboardPage() {
    const statsContainer = document.getElementById('dashboard-stats');
    const tableContainer = document.getElementById('dashboard-registrations-table');
    if (!statsContainer || !tableContainer) return;

    const session = getSession();
    if (!session || !session.isAdmin) return;

    function renderStats() {
      const users = readStorage(STORAGE_KEYS.USERS, []);
      const events = readStorage(STORAGE_KEYS.EVENTS, []);
      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);

      const membersCount = users.length;
      const upcoming = getUpcomingEvents(events);
      const upcomingCount = upcoming.length;
      const activeRegistrations = registrations.filter((r) => r.status !== 'مرفوض').length;
      const nearestEvent = upcoming[0] || null;

      statsContainer.innerHTML = `
        <article class="card stat-card">
          <span class="stat-label">عدد الأعضاء</span>
          <span class="stat-value">${membersCount}</span>
        </article>
        <article class="card stat-card">
          <span class="stat-label">الفعاليات القادمة</span>
          <span class="stat-value">${upcomingCount}</span>
        </article>
        <article class="card stat-card">
          <span class="stat-label">إجمالي التسجيلات</span>
          <span class="stat-value">${activeRegistrations}</span>
        </article>
        <article class="card stat-card">
          <span class="stat-label">أقرب فعالية قادمة</span>
          ${
            nearestEvent
              ? `<span class="stat-value-sm">${escapeHTML(nearestEvent.name)}</span>
                 <span class="text-muted tabular-nums" style="font-size:0.84rem;">${formatDateArabic(nearestEvent.date, false)}</span>`
              : `<span class="stat-value-sm text-muted">لا توجد فعاليات قادمة</span>`
          }
        </article>
      `;
    }

    function renderRegistrationsTable() {
      const registrations = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
      const events = readStorage(STORAGE_KEYS.EVENTS, []);

      if (registrations.length === 0) {
        tableContainer.innerHTML = `
          <div class="empty-state">
            <h3>لا توجد تسجيلات بعد</h3>
            <p>عند تسجيل الطلبة في الفعاليات ستظهر طلباتهم هنا للمراجعة والاعتماد.</p>
          </div>
        `;
        return;
      }

      const sorted = [...registrations].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      const rowsHTML = sorted
        .map((reg) => {
          const ev = events.find((item) => item.id === reg.eventId);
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
        btn.addEventListener('click', () => {
          const regId = btn.getAttribute('data-id');
          const nextStatus = btn.getAttribute('data-status');
          const allRegs = readStorage(STORAGE_KEYS.REGISTRATIONS, []);
          const updated = allRegs.map((item) =>
            item.id === regId ? { ...item, status: nextStatus } : item
          );
          writeStorage(STORAGE_KEYS.REGISTRATIONS, updated);
          renderStats();
          renderRegistrationsTable();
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

      function renderAdminNews() {
        const news = readStorage(STORAGE_KEYS.NEWS, []);
        if (news.length === 0) {
          newsListEl.innerHTML = '<p class="text-muted">لا توجد أخبار منشورة حالياً.</p>';
          return;
        }
        const sorted = [...news].sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );
        newsListEl.innerHTML = sorted
          .map(
            (n) => `
              <div class="card" style="padding:1rem;margin-bottom:0.75rem;flex-direction:row;align-items:center;justify-content:space-between;gap:1rem;">
                <div>
                  <strong>${escapeHTML(n.title)}</strong>
                  <p class="text-muted" style="font-size:0.86rem;">${formatDateArabic(n.date, false)}</p>
                </div>
                <button type="button" class="btn btn-sm btn-danger-outline delete-news-btn" data-news-id="${escapeHTML(n.id)}">حذف</button>
              </div>
            `
          )
          .join('');

        newsListEl.querySelectorAll('.delete-news-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-news-id');
            const current = readStorage(STORAGE_KEYS.NEWS, []);
            writeStorage(
              STORAGE_KEYS.NEWS,
              current.filter((item) => item.id !== id)
            );
            renderAdminNews();
          });
        });
      }

      newsForm.addEventListener('submit', (e) => {
        e.preventDefault();
        showAlert(newsAlert, '');
        const title = titleInput.value.trim();
        const content = contentInput.value.trim();
        if (title.length < 3 || content.length < 6) {
          showAlert(newsAlert, 'يرجى إدخال عنوان ومحتوى واضحين للخبر.', 'error');
          return;
        }
        const news = readStorage(STORAGE_KEYS.NEWS, []);
        news.push({
          id: generateId('news'),
          title,
          content,
          date: new Date().toISOString()
        });
        writeStorage(STORAGE_KEYS.NEWS, news);
        newsForm.reset();
        showAlert(newsAlert, 'تم نشر الخبر في الصفحة الرئيسية.', 'success');
        renderAdminNews();
      });

      renderAdminNews();
    }

    renderStats();
    renderRegistrationsTable();
    initNewsManager();
  }

  function compressImageToDataURL(file, maxWidth = 960, quality = 0.8) {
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
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function initAddEventPage() {
    const form = document.getElementById('add-event-form');
    if (!form) return;

    const session = getSession();
    if (!session || !session.isAdmin) return;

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
          uploadedImageDataUrl = await compressImageToDataURL(file);
          previewBox.innerHTML = `<img src="${uploadedImageDataUrl}" alt="معاينة صورة الفعالية" />`;
        } catch {
          uploadedImageDataUrl = '';
          previewBox.innerHTML = '<span>تعذر معاينة الصورة المختارة</span>';
        }
      });
    }

    form.addEventListener('submit', (e) => {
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

      if (name.length < 3) {
        nameErr.textContent = 'يرجى إدخال اسم الفعالية (3 أحرف على الأقل).';
        valid = false;
      }
      if (description.length < 10) {
        descErr.textContent = 'يرجى كتابة وصف واضح للفعالية (10 أحرف على الأقل).';
        valid = false;
      }
      if (!date || Number.isNaN(new Date(date).getTime())) {
        dateErr.textContent = 'يرجى تحديد تاريخ ووقت صحيحين.';
        valid = false;
      }
      if (location.length < 2) {
        locErr.textContent = 'يرجى تحديد مكان الفعالية.';
        valid = false;
      }
      if (!Number.isInteger(maxAttendees) || maxAttendees < 1) {
        maxErr.textContent = 'يجب أن يكون الحد الأقصى للحضور رقماً صحيحاً لا يقل عن 1.';
        valid = false;
      }
      if (!valid) return;

      const events = readStorage(STORAGE_KEYS.EVENTS, []);
      events.push({
        id: generateId('ev'),
        name,
        description,
        type,
        date,
        location,
        maxAttendees,
        image: uploadedImageDataUrl,
        createdAt: new Date().toISOString()
      });

      try {
        writeStorage(STORAGE_KEYS.EVENTS, events);
      } catch {
        showAlert(alertBox, 'مساحة التخزين المحلي ممتلئة. جرب استخدام صورة أصغر حجماً.', 'error');
        return;
      }

      form.reset();
      uploadedImageDataUrl = '';
      if (previewBox) {
        previewBox.innerHTML = '<span>معاينة الصورة ستظهر هنا فور اختيارها</span>';
      }
      showAlert(alertBox, 'تمت إضافة الفعالية بنجاح ونشرها في صفحة الفعاليات!', 'success');
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initDashboardPage();
    initAddEventPage();
  });
})();
