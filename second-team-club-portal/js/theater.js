/**
 * theater.js — Interactive University Auditorium / Theater Seat Map ("مسرح الجامعة")
 * Pure Vanilla JS + Custom Inline SVG Armchairs using strict Team 2 palette.
 */
(function () {
  'use strict';

  const { escapeHTML } = window.ClubPortal || {
    escapeHTML: (v) => String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
  };

  function indexToRowLabel(index) {
    if (index < 26) {
      return String.fromCharCode(65 + index);
    }
    const first = Math.floor((index - 26) / 26);
    const second = (index - 26) % 26;
    return String.fromCharCode(65 + Math.min(25, first)) + String.fromCharCode(65 + second);
  }

  function generateAuditoriumLayout(maxAttendees) {
    const rawCap = Math.max(1, Number(maxAttendees) || 30);
    const displayCap = Math.min(360, rawCap);

    let baseCols = 8;
    let aisleAfter = [4];

    if (displayCap <= 16) {
      baseCols = 6;
      aisleAfter = [3];
    } else if (displayCap <= 40) {
      baseCols = 8;
      aisleAfter = [4];
    } else if (displayCap <= 96) {
      baseCols = 12;
      aisleAfter = [3, 9];
    } else if (displayCap <= 192) {
      baseCols = 16;
      aisleAfter = [4, 12];
    } else {
      baseCols = 20;
      aisleAfter = [5, 15];
    }

    const totalRows = Math.max(2, Math.ceil(displayCap / baseCols));
    const vipRows = totalRows >= 4 ? 2 : 1;
    const balconyStart = totalRows >= 7 ? Math.max(vipRows + 3, Math.floor(totalRows * 0.72)) : totalRows + 1;

    const rows = [];
    const seatIndex = {};
    let allocated = 0;

    for (let r = 0; r < totalRows; r += 1) {
      const remaining = displayCap - allocated;
      if (remaining <= 0) break;

      const countInRow = Math.min(baseCols, remaining);
      const rowLabel = indexToRowLabel(r);

      let zone = 'orchestra';
      let zoneLabel = 'الصالة الرئيسية (الأوركسترا)';
      if (r < vipRows) {
        zone = 'vip';
        zoneLabel = 'الصفوف الأمامية VIP';
      } else if (r >= balconyStart) {
        zone = 'balcony';
        zoneLabel = 'الشرفة العلوية (البلكون)';
      }

      const seats = [];
      const midPoint = (countInRow + 1) / 2;

      // Compute balanced aisle positions if final row is shorter
      const activeAisles =
        countInRow === baseCols
          ? aisleAfter
          : countInRow >= 6
            ? [Math.floor(countInRow / 2)]
            : [];

      for (let s = 1; s <= countInRow; s += 1) {
        const code = `${rowLabel}${s}`;
        const distFromCenter = Math.abs(s - midPoint);
        const normDist = midPoint > 1 ? distFromCenter / midPoint : 0;
        const curveOffsetPx = Math.round(Math.pow(normDist, 1.8) * -10);

        let sectionLabel = 'الوسط';
        if (activeAisles.length === 2) {
          if (s <= activeAisles[0]) sectionLabel = 'الجناح الأيسر';
          else if (s > activeAisles[1]) sectionLabel = 'الجناح الأيمن';
        } else if (activeAisles.length === 1) {
          sectionLabel = s <= activeAisles[0] ? 'الجهة اليسرى' : 'الجهة اليمنى';
        }

        const seatObj = {
          code,
          rowIndex: r,
          rowLabel,
          seatNum: s,
          zone,
          zoneLabel,
          sectionLabel,
          distFromCenter,
          curveOffsetPx,
          hasAisleAfter: activeAisles.includes(s) && s < countInRow
        };

        seats.push(seatObj);
        seatIndex[code] = seatObj;
        allocated += 1;
      }

      rows.push({
        rowIndex: r,
        rowLabel,
        zone,
        zoneLabel,
        seats
      });
    }

    return {
      rawCap,
      displayCap: allocated,
      truncated: rawCap > 360,
      rows,
      seatIndex
    };
  }

  function buildSeatSVG(seatNum) {
    return `
      <svg viewBox="0 0 36 38" aria-hidden="true">
        <rect class="seat-arm" x="2" y="13" width="4.5" height="16" rx="2.2" />
        <rect class="seat-arm" x="29.5" y="13" width="4.5" height="16" rx="2.2" />
        <path class="seat-body" d="M7.5 7 C7.5 4.5 9.8 3 18 3 C26.2 3 28.5 4.5 28.5 7 L28.5 24 L7.5 24 Z" />
        <rect class="seat-body" x="6.5" y="22.5" width="23" height="8.5" rx="3.2" />
        <line x1="11" y1="31.5" x2="11" y2="35" stroke="rgba(245,243,255,0.42)" stroke-width="2" stroke-linecap="round" />
        <line x1="25" y1="31.5" x2="25" y2="35" stroke="rgba(245,243,255,0.42)" stroke-width="2" stroke-linecap="round" />
      </svg>
      <span class="theater-seat-num">${escapeHTML(String(seatNum))}</span>
    `;
  }

  function buildStageSVG() {
    return `
      <svg class="theater-stage-svg" viewBox="0 0 600 94" aria-hidden="true">
        <defs>
          <radialGradient id="stageBeamGrad" cx="50%" cy="10%" r="70%">
            <stop offset="0%" stop-color="#7C3AED" stop-opacity="0.48" />
            <stop offset="65%" stop-color="#7C3AED" stop-opacity="0.14" />
            <stop offset="100%" stop-color="#1E1B2E" stop-opacity="0" />
          </radialGradient>
          <linearGradient id="stageArchGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="rgba(124,58,237,0.25)" />
            <stop offset="50%" stop-color="#DB2777" />
            <stop offset="100%" stop-color="rgba(124,58,237,0.25)" />
          </linearGradient>
        </defs>
        <path d="M35 88 Q300 22 565 88 L595 94 L5 94 Z" fill="url(#stageBeamGrad)" />
        <path d="M24 58 Q300 4 576 58" fill="none" stroke="url(#stageArchGrad)" stroke-width="5" stroke-linecap="round" />
        <path d="M52 70 Q300 24 548 70" fill="none" stroke="rgba(245,243,255,0.28)" stroke-width="2" stroke-linecap="round" />
      </svg>
    `;
  }

  function pickRecommendedSeat(layout, occupiedSet) {
    let best = null;
    let bestScore = Infinity;

    layout.rows.forEach((row) => {
      row.seats.forEach((seat) => {
        if (occupiedSet.has(seat.code)) return;
        // Prefer row 1..3 center seats for great acoustics & sightline
        const idealRowDiff = Math.abs(row.rowIndex - (layout.rows.length >= 3 ? 1 : 0));
        const score = idealRowDiff * 2.2 + seat.distFromCenter * 1.4;
        if (score < bestScore) {
          bestScore = score;
          best = seat;
        }
      });
    });

    return best;
  }

  function describeSeatCode(seatCode, maxAttendees) {
    if (!seatCode) return null;
    const layout = generateAuditoriumLayout(maxAttendees);
    return layout.seatIndex[String(seatCode).toUpperCase()] || null;
  }

  function renderTheaterHall(container, options = {}) {
    if (!container) return null;

    const {
      maxAttendees = 30,
      occupiedSeats = [],
      yourSeatCode = '',
      initialSelectedSeat = '',
      mode = 'select',
      eventId = '',
      isFull = false,
      onSelect = null
    } = options;

    const layout = generateAuditoriumLayout(maxAttendees);
    const occupiedSet = new Set(
      (Array.isArray(occupiedSeats) ? occupiedSeats : [...occupiedSeats]).map((s) =>
        String(s || '').trim().toUpperCase()
      )
    );
    const mineUpper = yourSeatCode ? String(yourSeatCode).trim().toUpperCase() : '';
    if (mineUpper) {
      occupiedSet.add(mineUpper);
    }

    let selectedSeatCode = '';
    const candidateInit = initialSelectedSeat ? String(initialSelectedSeat).trim().toUpperCase() : '';
    if (candidateInit && layout.seatIndex[candidateInit] && !occupiedSet.has(candidateInit) && !isFull) {
      selectedSeatCode = candidateInit;
    }

    let zoomScale = 1;
    const availableCount = Math.max(0, layout.displayCap - occupiedSet.size);

    container.innerHTML = `
      <div class="theater-hall" role="region" aria-label="خريطة مقاعد مسرح الجامعة التفاعلية">
        <div class="theater-topbar">
          <div class="theater-title-group">
            <h3>مسرح الجامعة العربية التفاعلي</h3>
            <p class="theater-sub">
              متاح <span class="mono-num" style="color:#F5F3FF;font-weight:700;">${availableCount}</span> مقعداً
              · محجوز <span class="mono-num">${occupiedSet.size}</span>
              ${layout.truncated ? `· عرض أول ${layout.displayCap} مقعد من أصل ${layout.rawCap}` : `· إجمالي السعة ${layout.displayCap}`}
            </p>
          </div>
          <div class="theater-controls">
            <button type="button" class="theater-best-btn" data-action="best" ${availableCount === 0 || isFull ? 'disabled' : ''}>
              رشّح لي أفضل مقعد
            </button>
            <div class="theater-zoom-group" aria-label="تكبير وتصغير الخريطة">
              <button type="button" class="theater-zoom-btn" data-zoom="-" aria-label="تصغير">−</button>
              <button type="button" class="theater-zoom-btn" data-zoom="1" id="theater-zoom-label">100%</button>
              <button type="button" class="theater-zoom-btn" data-zoom="+" aria-label="تكبير">+</button>
            </div>
          </div>
        </div>

        <div class="theater-stage-wrap">
          ${buildStageSVG()}
          <div class="theater-stage-caption">منصة مسرح الجامعة — اتجاه العرض</div>
        </div>

        <p class="theater-swipe-hint">اسحب يميناً ويساراً لاستعراض كافة أجنحة المسرح</p>

        <div class="theater-viewport">
          <div class="theater-canvas" id="theater-canvas-inner"></div>
        </div>

        <div class="theater-legend" aria-label="دليل ألوان المقاعد">
          <span class="theater-legend-item"><span class="legend-swatch avail"></span>متاح</span>
          <span class="theater-legend-item"><span class="legend-swatch vip"></span>أمامي VIP</span>
          <span class="theater-legend-item"><span class="legend-swatch selected"></span>مقعدك المختار</span>
          <span class="theater-legend-item"><span class="legend-swatch occupied"></span>محجوز</span>
          ${mineUpper ? '<span class="theater-legend-item"><span class="legend-swatch yours"></span>حجزك المؤكد</span>' : ''}
        </div>

        <div class="seat-ticket-preview" id="theater-ticket-preview"></div>
      </div>
    `;

    const canvasEl = container.querySelector('#theater-canvas-inner');
    const zoomLabelEl = container.querySelector('#theater-zoom-label');
    const ticketPreviewEl = container.querySelector('#theater-ticket-preview');
    const bestBtn = container.querySelector('[data-action="best"]');

    function renderRows() {
      let lastZone = '';
      const fragments = [];

      layout.rows.forEach((row) => {
        if (row.zone !== lastZone) {
          lastZone = row.zone;
          const bannerClass = row.zone === 'balcony' ? 'theater-zone-banner balcony' : 'theater-zone-banner';
          fragments.push(`<div class="${bannerClass}">${escapeHTML(row.zoneLabel)}</div>`);
        }

        const seatsHTML = row.seats
          .map((seat) => {
            const isMine = Boolean(mineUpper && seat.code === mineUpper);
            const isOccupied = !isMine && occupiedSet.has(seat.code);
            const isSelected = seat.code === selectedSeatCode;
            const classes = ['theater-seat'];
            if (seat.zone === 'vip') classes.push('is-vip');
            if (isMine) classes.push('is-yours');
            else if (isOccupied) classes.push('is-occupied');
            if (isSelected) classes.push('is-selected');

            const disabledAttr = isMine || isOccupied || isFull ? 'disabled' : '';
            const statusText = isMine
              ? 'حجزك الحالي'
              : isOccupied
                ? 'محجوز'
                : isSelected
                  ? 'مختار الآن'
                  : 'متاح للحجز';
            const titleText = `${seat.code} · ${seat.zoneLabel} · ${seat.sectionLabel} (${statusText})`;
            const styleAttr = seat.curveOffsetPx
              ? `style="top:${seat.curveOffsetPx}px;"`
              : '';

            const btn = `
              <button
                type="button"
                class="${classes.join(' ')}"
                data-seat-code="${escapeHTML(seat.code)}"
                title="${escapeHTML(titleText)}"
                aria-label="${escapeHTML(titleText)}"
                ${disabledAttr}
                ${styleAttr}
              >
                ${buildSeatSVG(seat.seatNum)}
              </button>
            `;
            const aisle = seat.hasAisleAfter ? '<span class="theater-aisle" aria-hidden="true"></span>' : '';
            return btn + aisle;
          })
          .join('');

        fragments.push(`
          <div class="theater-row" data-row="${escapeHTML(row.rowLabel)}">
            <span class="theater-row-tag">${escapeHTML(row.rowLabel)}</span>
            <div class="theater-row-seats">${seatsHTML}</div>
            <span class="theater-row-tag">${escapeHTML(row.rowLabel)}</span>
          </div>
        `);
      });

      canvasEl.innerHTML = fragments.join('');

      canvasEl.querySelectorAll('.theater-seat:not(:disabled)').forEach((btn) => {
        btn.addEventListener('click', () => {
          const code = btn.getAttribute('data-seat-code') || '';
          selectedSeatCode = selectedSeatCode === code ? '' : code;
          renderRows();
          renderTicketPreview();
          if (typeof onSelect === 'function') {
            onSelect(selectedSeatCode ? layout.seatIndex[selectedSeatCode] : null);
          }
        });
      });
    }

    function renderTicketPreview() {
      if (mineUpper && mode === 'preview') {
        const mineInfo = layout.seatIndex[mineUpper];
        ticketPreviewEl.innerHTML = `
          <div class="seat-ticket-main">
            <div class="seat-ticket-code has-seat">${escapeHTML(mineUpper)}</div>
            <div class="seat-ticket-meta">
              <strong>مقعدك محجوز مسبقاً: ${escapeHTML(mineUpper)}</strong>
              <span>${mineInfo ? `${escapeHTML(mineInfo.zoneLabel)} · ${escapeHTML(mineInfo.sectionLabel)}` : 'حجز مسجل بحسابك'}</span>
            </div>
          </div>
          <a href="profile.html" class="btn btn-sm btn-primary">عرض التذكرة في ملفي</a>
        `;
        return;
      }

      if (isFull || availableCount === 0) {
        ticketPreviewEl.innerHTML = `
          <div class="seat-ticket-main">
            <div class="seat-ticket-code">0</div>
            <div class="seat-ticket-meta">
              <strong>اكتملت مقاعد القاعة</strong>
              <span>جميع مقاعد هذه الفعالية محجوزة حالياً.</span>
            </div>
          </div>
        `;
        return;
      }

      const seat = selectedSeatCode ? layout.seatIndex[selectedSeatCode] : null;
      if (!seat) {
        ticketPreviewEl.innerHTML = `
          <div class="seat-ticket-main">
            <div class="seat-ticket-code">—</div>
            <div class="seat-ticket-meta">
              <strong>اختر مقعدك من خريطة المسرح أعلاه</strong>
              <span>اضغط على أي كرسي متاح أو استخدم زر "رشّح لي أفضل مقعد".</span>
            </div>
          </div>
        `;
        return;
      }

      const actionMarkup =
        mode === 'preview' && eventId
          ? `<a href="register-event.html?id=${encodeURIComponent(eventId)}&seat=${encodeURIComponent(seat.code)}" class="btn btn-action">احجز المقعد ${escapeHTML(seat.code)} الآن</a>`
          : `<span class="badge-purple">تم اختيار المقعد للتسجيل</span>`;

      ticketPreviewEl.innerHTML = `
        <div class="seat-ticket-main">
          <div class="seat-ticket-code has-seat">${escapeHTML(seat.code)}</div>
          <div class="seat-ticket-meta">
            <strong>المقعد ${escapeHTML(seat.code)} · الصف ${escapeHTML(seat.rowLabel)}</strong>
            <span>${escapeHTML(seat.zoneLabel)} · ${escapeHTML(seat.sectionLabel)}</span>
          </div>
        </div>
        ${actionMarkup}
      `;
    }

    function applyZoom(nextScale) {
      zoomScale = Math.max(0.75, Math.min(1.3, Number(nextScale) || 1));
      canvasEl.style.transform = `scale(${zoomScale.toFixed(2)})`;
      if (zoomLabelEl) {
        zoomLabelEl.textContent = `${Math.round(zoomScale * 100)}%`;
      }
    }

    container.querySelectorAll('[data-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const op = btn.getAttribute('data-zoom');
        if (op === '+') applyZoom(zoomScale + 0.12);
        else if (op === '-') applyZoom(zoomScale - 0.12);
        else applyZoom(1);
      });
    });

    if (bestBtn) {
      bestBtn.addEventListener('click', () => {
        const best = pickRecommendedSeat(layout, occupiedSet);
        if (!best) return;
        selectedSeatCode = best.code;
        renderRows();
        renderTicketPreview();
        if (typeof onSelect === 'function') {
          onSelect(best);
        }
        const targetBtn = canvasEl.querySelector(`[data-seat-code="${best.code}"]`);
        if (targetBtn && typeof targetBtn.scrollIntoView === 'function') {
          targetBtn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
      });
    }

    renderRows();
    renderTicketPreview();

    if (selectedSeatCode && typeof onSelect === 'function') {
      onSelect(layout.seatIndex[selectedSeatCode]);
    }

    return {
      getSelectedSeat: () => (selectedSeatCode ? layout.seatIndex[selectedSeatCode] : null),
      markOccupied: (code) => {
        if (!code) return;
        const upper = String(code).trim().toUpperCase();
        occupiedSet.add(upper);
        if (selectedSeatCode === upper) selectedSeatCode = '';
        renderRows();
        renderTicketPreview();
      }
    };
  }

  window.ClubTheater = {
    generateAuditoriumLayout,
    renderTheaterHall,
    describeSeatCode
  };
})();
