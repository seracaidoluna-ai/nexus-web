/* ==========================================================================
   NEXUS · Portal público — interacciones nativas + API real (JavaScript puro)
   - Sin dependencias externas.
   - Reclutamiento: POST real a /api/reclutamiento (persistencia en servidor).
   - Activación: lectura segura del token con URLSearchParams, comprobación en
     /api/activar, evaluación técnica automática (/api/evaluacion/validar) y
     descarga real del panel de empleado solo en PC / Escritorio.
   - Descargas: enlaces reales a /api/descargar/... con detección del SO.
   - El token nunca se guarda en cookies, localStorage ni consola; solo se
     muestra enmascarado.
   ========================================================================== */

/* URL base del backend NEXUS.
   - "" (por defecto): mismo origen que sirve el portal (recomendado, /portal/).
   - Si el portal se publica en otro dominio, define aquí la base del backend,
     por ejemplo: "https://nexus.example.com" o "http://127.0.0.1:8001". */
const API_URL = "";

(function () {
  'use strict';

  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function $(selector, scope) {
    return (scope || document).querySelector(selector);
  }

  function $all(selector, scope) {
    return Array.prototype.slice.call((scope || document).querySelectorAll(selector));
  }

  function setText(node, value) {
    if (node) {
      node.textContent = value === undefined || value === null || value === '' ? '—' : String(value);
    }
  }

  function apiUrl(path) {
    var base = typeof API_URL === 'string' ? API_URL.replace(/\/+$/, '') : '';
    return base + path;
  }

  function apiErrorFrom(payload, fallbackMessage) {
    var detail = payload && typeof payload === 'object' ? payload.error : null;
    if (detail && typeof detail === 'object') {
      return {
        code: detail.code ? String(detail.code) : '',
        message: detail.message ? String(detail.message) : fallbackMessage
      };
    }
    return { code: '', message: fallbackMessage };
  }

  /* Petición JSON a la API pública. Devuelve { ok, status, payload } y lanza
     un error de red si no se puede contactar con el servidor. */
  function fetchJson(url, options) {
    var opts = options || {};
    var headers = { Accept: 'application/json' };
    var request = {
      method: opts.method || 'GET',
      credentials: 'omit',
      cache: 'no-store',
      headers: headers
    };

    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      request.body = JSON.stringify(opts.body);
    }

    return fetch(url, request).then(function (response) {
      return response.text().then(function (text) {
        var payload = null;
        if (text) {
          try {
            payload = JSON.parse(text);
          } catch (error) {
            payload = null;
          }
        }
        return { ok: response.ok, status: response.status, payload: payload };
      });
    });
  }

  /* ------------------------------------------------------------------------
     Navegación móvil (<details>) y año del pie de página
     ------------------------------------------------------------------------ */
  function initMobileNav() {
    var mobileNav = $('.mobile-nav');
    if (!mobileNav) return;

    var summary = $('summary', mobileNav);

    function closeMenu() {
      mobileNav.removeAttribute('open');
    }

    $all('a', mobileNav).forEach(function (link) {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('click', function (event) {
      if (mobileNav.open && !mobileNav.contains(event.target)) {
        closeMenu();
      }
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && mobileNav.open) {
        closeMenu();
        if (summary) summary.focus();
      }
    });
  }

  function initYear() {
    var year = $('[data-year]');
    if (year) {
      year.textContent = new Date().getFullYear();
    }
  }

  /* ------------------------------------------------------------------------
     Transiciones suaves de entrada (progressive enhancement)
     ------------------------------------------------------------------------ */
  function initReveal() {
    var items = $all('[data-reveal]');
    if (!items.length) return;

    if (reduceMotion || !('IntersectionObserver' in window)) {
      items.forEach(function (el) {
        el.classList.add('is-revealed');
      });
      return;
    }

    var viewportH = window.innerHeight || document.documentElement.clientHeight;
    var pending = [];

    items.forEach(function (el) {
      var rect = el.getBoundingClientRect();
      if (rect.top < viewportH * 0.94) {
        el.classList.add('is-revealed');
      } else {
        el.classList.add('reveal-pending');
        pending.push(el);
      }
    });

    if (!pending.length) return;

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.remove('reveal-pending');
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });

    pending.forEach(function (el) {
      observer.observe(el);
    });
  }

  function scrollToControl(control) {
    if (!control) return;
    if (!reduceMotion && typeof control.scrollIntoView === 'function') {
      control.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
    try {
      control.focus({ preventScroll: true });
    } catch (error) {
      control.focus();
    }
  }

  /* ------------------------------------------------------------------------
     Utilidades del formulario
     ------------------------------------------------------------------------ */
  function fieldErrorEl(control) {
    return document.getElementById(control.id + '-error');
  }

  function setFieldError(control, message) {
    var errorEl = fieldErrorEl(control);
    if (!errorEl) return;

    if (message) {
      errorEl.textContent = message;
      errorEl.hidden = false;
      control.setAttribute('aria-invalid', 'true');
    } else {
      errorEl.textContent = '';
      errorEl.hidden = true;
      control.removeAttribute('aria-invalid');
    }
  }

  function isValidEmail(value) {
    // Comprobación ligera; el navegador ya valida type="email" como primera barrera.
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
  }

  function formatUtcDateTime(value) {
    var parsed = new Date(value);
    if (isNaN(parsed.getTime())) return '';
    var two = function (n) {
      return n < 10 ? '0' + n : String(n);
    };
    return two(parsed.getUTCDate()) + '/' + two(parsed.getUTCMonth() + 1) + '/' +
      parsed.getUTCFullYear() + ' ' + two(parsed.getUTCHours()) + ':' +
      two(parsed.getUTCMinutes()) + ' UTC';
  }

  /* ------------------------------------------------------------------------
     Reclutamiento privado: envío real a /api/reclutamiento
     ------------------------------------------------------------------------ */
  function initRecruitForm() {
    var form = $('#form-reclutamiento');
    if (!form) return;

    var wrap = $('#form-wrap');
    var success = $('#solicitud-enviada');
    var alertBox = $('#form-alert');
    var alertText = $('#form-alert-text');
    var nombre = $('#nombre');
    var correo = $('#correo');
    var area = $('#area');
    var experiencia = $('#experiencia');
    var acepto = $('#acepto');
    var counter = $('#experiencia-count');
    var nuevaSolicitud = $('#nueva-solicitud');
    var submitBtn = $('#submit-reclutamiento');
    var submitLabel = submitBtn ? $('[data-submit-label]', submitBtn) : null;
    var defaultSubmitLabel = submitLabel ? submitLabel.textContent : 'Enviar solicitud';
    var pronounInputs = $all('input[name="pronombres"]', form);

    var MAX_EXPERIENCIA = 600;
    var MIN_EXPERIENCIA = 20;
    var sending = false;

    var validators = {
      nombre: function () {
        var value = nombre.value.trim();
        if (!value) return 'Escribe tu nombre completo o un alias.';
        if (value.length < 2) return 'Usa al menos 2 caracteres.';
        if (value.length > 80) return 'Usa 80 caracteres como máximo.';
        return '';
      },
      correo: function () {
        var value = correo.value.trim();
        if (!value) return 'Escribe un correo de contacto.';
        if (!isValidEmail(value)) return 'Introduce un correo válido, por ejemplo nombre@dominio.com.';
        return '';
      },
      area: function () {
        return area.value ? '' : 'Selecciona tu área o habilidad principal.';
      },
      experiencia: function () {
        var value = experiencia.value.trim();
        if (!value) return 'Cuéntanos brevemente tu experiencia.';
        if (value.length < MIN_EXPERIENCIA) {
          return 'Escribe al menos ' + MIN_EXPERIENCIA + ' caracteres (llevas ' + value.length + ').';
        }
        if (value.length > MAX_EXPERIENCIA) {
          return 'Resume tu experiencia en ' + MAX_EXPERIENCIA + ' caracteres como máximo.';
        }
        return '';
      },
      acepto: function () {
        return acepto.checked ? '' : 'Confirma que la información es veraz para enviar tu solicitud.';
      }
    };

    var controls = {
      nombre: nombre,
      correo: correo,
      area: area,
      experiencia: experiencia,
      acepto: acepto
    };

    var order = ['nombre', 'correo', 'area', 'experiencia', 'acepto'];

    function validateField(name) {
      var message = validators[name]();
      setFieldError(controls[name], message);
      return !message;
    }

    function clearFieldErrors() {
      order.forEach(function (name) {
        setFieldError(controls[name], '');
      });
    }

    function updateCounter() {
      if (!counter) return;
      var length = experiencia.value.length;
      counter.textContent = length + ' / ' + MAX_EXPERIENCIA;
      counter.classList.toggle('is-near', length >= MAX_EXPERIENCIA - 40);
    }

    function hideAlert() {
      if (alertBox) alertBox.hidden = true;
    }

    function showAlert(message) {
      if (!alertBox) return;
      alertBox.hidden = false;
      if (alertText) {
        alertText.textContent = message || 'Revisa los campos marcados antes de enviar tu solicitud.';
      }
    }

    function selectedPronouns() {
      for (var i = 0; i < pronounInputs.length; i += 1) {
        if (pronounInputs[i].checked) return pronounInputs[i].value;
      }
      return '';
    }

    function setSending(flag) {
      sending = flag;
      if (submitBtn) {
        submitBtn.disabled = flag;
        submitBtn.setAttribute('aria-busy', flag ? 'true' : 'false');
      }
      if (submitLabel) {
        submitLabel.textContent = flag ? 'Enviando solicitud…' : defaultSubmitLabel;
      }
      form.classList.toggle('is-sending', flag);
    }

    function showSuccess(postulacion) {
      var refEl = $('#solicitud-ref');
      var dateEl = $('#solicitud-fecha');
      var emailEl = $('#solicitud-correo');
      var reference = postulacion && postulacion.referencia ? postulacion.referencia : '—';
      var registered = postulacion && postulacion.fecha_registro
        ? (formatUtcDateTime(postulacion.fecha_registro) || postulacion.fecha_registro)
        : formatUtcDateTime(new Date().toISOString());

      if (refEl) refEl.textContent = reference;
      if (dateEl) dateEl.textContent = registered;
      if (emailEl) {
        emailEl.textContent = postulacion && postulacion.correo
          ? postulacion.correo
          : correo.value.trim();
      }

      if (wrap) wrap.hidden = true;
      if (success) {
        success.hidden = false;
        success.classList.add('is-entering');
        try {
          success.focus({ preventScroll: true });
        } catch (error) {
          success.focus();
        }
        if (typeof success.scrollIntoView === 'function') {
          success.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
        }
      }
    }

    function applyServerError(error) {
      var code = error.code;
      if (code === 'INVALID_EMAIL') {
        setFieldError(correo, error.message);
        showAlert();
        scrollToControl(correo);
        return;
      }
      if (code === 'INVALID_AREA') {
        setFieldError(area, error.message);
        showAlert();
        scrollToControl(area);
        return;
      }
      if (code === 'CONSENT_REQUIRED') {
        setFieldError(acepto, error.message);
        showAlert();
        scrollToControl(acepto);
        return;
      }
      if (code === 'INVALID_FIELD') {
        var lower = error.message.toLowerCase();
        if (lower.indexOf('nombre') !== -1 || lower.indexOf('alias') !== -1) {
          setFieldError(nombre, error.message);
          showAlert();
          scrollToControl(nombre);
          return;
        }
        if (lower.indexOf('experiencia') !== -1) {
          setFieldError(experiencia, error.message);
          showAlert();
          scrollToControl(experiencia);
          return;
        }
      }
      showAlert(error.message || 'No se pudo enviar tu solicitud. Inténtalo de nuevo.');
    }

    // Al corregir un campo con error, este desaparece en cuanto vuelve a ser válido.
    order.forEach(function (name) {
      var control = controls[name];
      var eventName = control.type === 'checkbox' || control.tagName === 'SELECT' ? 'change' : 'input';

      control.addEventListener(eventName, function () {
        if (control.getAttribute('aria-invalid') === 'true') {
          validateField(name);
        }
        if (name === 'experiencia') updateCounter();
      });
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      if (sending) return;

      hideAlert();
      clearFieldErrors();

      var firstInvalid = null;

      order.forEach(function (name) {
        var ok = validateField(name);
        if (!ok && !firstInvalid) firstInvalid = controls[name];
      });

      if (firstInvalid) {
        showAlert();
        scrollToControl(firstInvalid);
        return;
      }

      var payload = {
        nombre_alias: nombre.value.trim(),
        correo: correo.value.trim(),
        genero_pronombres: selectedPronouns(),
        area_habilidad: area.value,
        experiencia: experiencia.value.trim(),
        acepto: true
      };

      setSending(true);

      fetchJson(apiUrl('/api/reclutamiento'), { method: 'POST', body: payload })
        .then(function (result) {
          if (result.ok && result.payload && result.payload.postulacion) {
            setSending(false);
            showSuccess(result.payload.postulacion);
            return;
          }
          setSending(false);
          var fallback = result.status === 409
            ? 'Ya existe una postulación activa con este correo. Admin 0 revisará la solicitud existente.'
            : 'No se pudo enviar tu solicitud (HTTP ' + result.status + '). Inténtalo de nuevo.';
          applyServerError(apiErrorFrom(result.payload, fallback));
        })
        .catch(function () {
          setSending(false);
          showAlert('No se pudo contactar con el servidor NEXUS. Comprueba tu conexión e inténtalo de nuevo.');
        });
    });

    if (nuevaSolicitud) {
      nuevaSolicitud.addEventListener('click', function () {
        form.reset();
        clearFieldErrors();
        hideAlert();
        updateCounter();

        if (success) success.hidden = true;
        if (wrap) wrap.hidden = false;

        nombre.focus();
        if (wrap && typeof wrap.scrollIntoView === 'function') {
          wrap.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' });
        }
      });
    }

    updateCounter();
  }

  /* ------------------------------------------------------------------------
     Activación de acceso: comprobación en servidor + evaluación + descarga
     ------------------------------------------------------------------------ */
  function maskToken(token) {
    if (!token) return '••••••••';
    if (token.length <= 4) return '••••••••';
    var tail = token.slice(-4);
    var dots = Math.min(10, Math.max(4, token.length - 4));
    return new Array(dots + 1).join('•') + tail;
  }

  var ACTIVATION_TITLES = {
    loading: 'Activación de acceso — NEXUS',
    invalid: 'Enlace no disponible · Activación — NEXUS',
    quiz: 'Evaluación técnica · Activación — NEXUS',
    passed: 'Acceso habilitado · Activación — NEXUS',
    failed: 'Acceso bloqueado · Activación — NEXUS'
  };

  var ACTIVATION_ERRORS = {
    TOKEN_USED: { eyebrow: 'Enlace ya utilizado', title: 'Este enlace ya fue utilizado' },
    TOKEN_EXPIRED: { eyebrow: 'Enlace caducado', title: 'El enlace de activación caducó' },
    APPLICATION_REJECTED: { eyebrow: 'Solicitud rechazada', title: 'Tu solicitud fue rechazada' },
    EVALUATION_BLOCKED: { eyebrow: 'Acceso bloqueado', title: 'Evaluación no superada' },
    APPROVAL_REQUIRED: { eyebrow: 'Solicitud pendiente', title: 'Pendiente de revisión por Admin 0' },
    TOKEN_NOT_FOUND: { eyebrow: 'Enlace no encontrado', title: 'Enlace inválido o expirado' },
    INVALID_TOKEN_FORMAT: { eyebrow: 'Enlace no válido', title: 'Enlace inválido o expirado' },
    TOKEN_REQUIRED: { eyebrow: 'Enlace incompleto', title: 'Falta el token de activación' },
    DOWNLOAD_NOT_AUTHORIZED: { eyebrow: 'Evaluación pendiente', title: 'Debes aprobar la evaluación técnica' },
    DESKTOP_ONLY: { eyebrow: 'Solo PC / Escritorio', title: 'Descarga no disponible en móvil' }
  };

  function initActivation() {
    var root = $('[data-activation]');
    if (!root) return;

    var panels = {
      loading: $('[data-state="loading"]', root),
      invalid: $('[data-state="invalid"]', root),
      quiz: $('[data-state="quiz"]', root),
      passed: $('[data-state="passed"]', root),
      failed: $('[data-state="failed"]', root)
    };
    if (!panels.invalid || !panels.quiz || !panels.passed || !panels.failed) return;

    var els = {
      invalidEyebrow: $('#invalid-eyebrow'),
      invalidTitle: $('#invalid-title'),
      invalidReason: $('#invalid-reason'),
      retry: $('#retry-activation'),

      mobileQuizNotice: $('#mobile-quiz-notice'),
      quizArea: $('#quiz-area'),
      quizTotal: $('#quiz-total'),
      quizMin: $('#quiz-min'),
      quizName: $('#quiz-name'),
      quizRef: $('#quiz-ref'),
      quizAreaReceipt: $('#quiz-area-receipt'),
      tokenMaskQuiz: $('#token-mask-quiz'),
      quizAlert: $('#quiz-alert'),
      quizAlertText: $('#quiz-alert-text'),
      quizForm: $('#quiz-form'),
      quizQuestions: $('#quiz-questions'),
      quizSubmit: $('#quiz-submit'),
      quizSubmitLabel: $('#quiz-submit-label'),

      mobilePassedNotice: $('#mobile-passed-notice'),
      passedEyebrow: $('#passed-eyebrow'),
      passedLead: $('#passed-lead'),
      passedName: $('#passed-name'),
      passedRef: $('#passed-ref'),
      passedScore: $('#passed-score'),
      passedStatusLabel: $('#passed-status-label'),
      passedDesktopActions: $('#passed-desktop-actions'),
      passedMobileActions: $('#passed-mobile-actions'),
      employeeDownload: $('#employee-download'),
      employeeDownloadLabel: $('#employee-download-label'),
      employeeDownloadNote: $('#employee-download-note'),

      failedLead: $('#failed-lead'),
      failedName: $('#failed-name'),
      failedRef: $('#failed-ref'),
      failedScore: $('#failed-score'),
      failedMin: $('#failed-min')
    };

    // Formato esperado: identificador opaco y seguro para URL (letras, dígitos, . _ ~ -).
    var TOKEN_PATTERN = /^[A-Za-z0-9._~-]{1,128}$/;
    var params = new URLSearchParams(window.location.search);
    var rawToken = params.get('token');
    var token = typeof rawToken === 'string' ? rawToken.trim() : '';
    var tokenIsValid = token !== '' && TOKEN_PATTERN.test(token);

    var currentApplication = null;
    var currentDevice = 'desktop';
    var lastScore = null;
    var quizQuestions = [];
    var quizBusy = false;
    var started = false;

    var QUIZ_SUBMIT_LABEL = els.quizSubmitLabel ? els.quizSubmitLabel.textContent : 'Enviar evaluación';
    var DOWNLOAD_NOTE_DEFAULT = els.employeeDownloadNote
      ? els.employeeDownloadNote.textContent.trim()
      : 'Enlace de un solo uso: se invalida en cuanto se completa la descarga. No lo compartas ni lo reenvíes.';

    function focusPanel(panel) {
      if (!panel) return;
      try {
        panel.focus({ preventScroll: true });
      } catch (error) {
        panel.focus();
      }
    }

    function setPanel(name) {
      root.setAttribute('data-status', name);
      Object.keys(panels).forEach(function (key) {
        var panel = panels[key];
        if (!panel) return;
        var active = key === name;
        panel.hidden = !active;
        if (active) {
          panel.classList.add('is-entering');
          focusPanel(panel);
        }
      });
      document.title = ACTIVATION_TITLES[name] || ACTIVATION_TITLES.loading;
    }

    function hideQuizAlert() {
      if (els.quizAlert) els.quizAlert.hidden = true;
    }

    function showQuizAlert(message) {
      if (!els.quizAlert) return;
      els.quizAlert.hidden = false;
      if (els.quizAlertText) {
        els.quizAlertText.textContent = message || 'Revisa tus respuestas antes de enviar la evaluación.';
      }
    }

    function setQuizSubmitting(flag) {
      if (els.quizSubmit) {
        els.quizSubmit.disabled = flag;
        els.quizSubmit.setAttribute('aria-busy', flag ? 'true' : 'false');
      }
      if (els.quizSubmitLabel) {
        els.quizSubmitLabel.textContent = flag ? 'Corrigiendo evaluación…' : QUIZ_SUBMIT_LABEL;
      }
      if (els.quizForm) {
        els.quizForm.classList.toggle('is-sending', flag);
      }
    }

    function showInvalid(reason, options) {
      var opts = options || {};
      if (els.invalidEyebrow) {
        els.invalidEyebrow.textContent = opts.eyebrow || 'Enlace no disponible';
      }
      if (els.invalidTitle) {
        els.invalidTitle.textContent = opts.title || 'Enlace inválido o expirado';
      }
      if (els.invalidReason) {
        els.invalidReason.textContent = reason || 'No encontramos ningún token de activación en la dirección. Abre el enlace completo que recibiste de Admin 0 o solicita uno nuevo.';
      }
      if (els.retry) {
        els.retry.hidden = !opts.retry;
      }
      setPanel('invalid');
    }

    function applyFailure(error, status) {
      var info = ACTIVATION_ERRORS[error.code];
      if (info) {
        showInvalid(error.message, { eyebrow: info.eyebrow, title: info.title, retry: false });
        return;
      }
      if (status >= 500 || status === 0) {
        showInvalid(
          error.message || 'El servidor NEXUS no pudo comprobar el enlace en este momento. Inténtalo de nuevo en unos instantes.',
          { eyebrow: 'Sin conexión', title: 'No se pudo comprobar el enlace', retry: true }
        );
        return;
      }
      showInvalid(error.message, { retry: false });
    }

    function clearEmployeeDownload() {
      if (!els.employeeDownload) return;
      els.employeeDownload.hidden = true;
      els.employeeDownload.removeAttribute('href');
      els.employeeDownload.removeAttribute('download');
      els.employeeDownload.classList.remove('is-used');
      delete els.employeeDownload.dataset.used;
    }

    function renderQuiz(payload) {
      var evaluation = payload.evaluation || {};
      var app = payload.application || {};
      currentApplication = app;

      quizQuestions = Array.isArray(evaluation.questions) ? evaluation.questions : [];
      var total = Number(evaluation.total_questions) || quizQuestions.length;
      var minimum = Number(evaluation.passing_score) || 70;
      var areaName = app.area_habilidad || evaluation.area || 'tu área';

      setText(els.quizArea, areaName);
      setText(els.quizAreaReceipt, areaName);
      setText(els.quizName, app.nombre_alias || '—');
      setText(els.quizRef, app.referencia || '—');
      setText(els.quizTotal, String(total));
      setText(els.quizMin, minimum + '%');

      if (els.tokenMaskQuiz) {
        els.tokenMaskQuiz.textContent = maskToken(token);
        els.tokenMaskQuiz.setAttribute(
          'aria-label',
          token.length > 4 ? 'Token enmascarado, termina en ' + token.slice(-4) : 'Token enmascarado'
        );
      }

      if (els.mobileQuizNotice) {
        els.mobileQuizNotice.hidden = currentDevice !== 'mobile';
      }

      hideQuizAlert();
      setQuizSubmitting(false);

      if (els.quizQuestions) {
        els.quizQuestions.replaceChildren();
        quizQuestions.forEach(function (question, index) {
          var qid = question && question.id ? String(question.id) : 'q' + (index + 1);
          var options = question && Array.isArray(question.options) ? question.options : [];

          var fieldset = document.createElement('fieldset');
          fieldset.className = 'quiz-question';
          fieldset.dataset.questionId = qid;

          var legend = document.createElement('legend');
          legend.className = 'quiz-question-head';
          var num = document.createElement('span');
          num.className = 'quiz-question-num';
          num.setAttribute('aria-hidden', 'true');
          num.textContent = (index + 1 < 10 ? '0' : '') + (index + 1);
          var prompt = document.createElement('span');
          prompt.className = 'quiz-question-prompt';
          prompt.textContent = question && question.prompt ? String(question.prompt) : '';
          legend.append(num, prompt);

          var optionsList = document.createElement('div');
          optionsList.className = 'quiz-options';
          var letters = 'ABCD';
          options.forEach(function (optionText, optionIndex) {
            var label = document.createElement('label');
            label.className = 'quiz-option';

            var input = document.createElement('input');
            input.type = 'radio';
            input.name = qid;
            input.value = String(optionIndex);

            var face = document.createElement('span');
            face.className = 'quiz-option-face';
            var letter = document.createElement('span');
            letter.className = 'quiz-option-letter';
            letter.setAttribute('aria-hidden', 'true');
            letter.textContent = letters.charAt(optionIndex) || String(optionIndex + 1);
            var text = document.createElement('span');
            text.className = 'quiz-option-text';
            text.textContent = String(optionText || '');
            face.append(letter, text);

            label.append(input, face);
            optionsList.appendChild(label);
          });

          var error = document.createElement('p');
          error.className = 'field-error';
          error.id = qid + '-error';
          error.hidden = true;

          fieldset.append(legend, optionsList, error);
          els.quizQuestions.appendChild(fieldset);
        });
      }

      setPanel('quiz');
    }

    function markQuestionInvalid(fieldset, invalid, message) {
      if (!fieldset) return;
      fieldset.classList.toggle('is-invalid', !!invalid);
      var error = fieldset.querySelector('.field-error');
      if (error) {
        if (message) {
          error.textContent = message;
          error.hidden = false;
        } else {
          error.textContent = '';
          error.hidden = true;
        }
      }
    }

    function renderPassed(data) {
      var payload = data || {};
      var app = payload.application || currentApplication || {};
      var device = payload.device === 'mobile' ? 'mobile' : 'desktop';
      var isMobile = device === 'mobile';
      currentDevice = device;

      var score = typeof lastScore === 'number' ? lastScore : null;
      if (typeof payload.puntaje === 'number') {
        score = payload.puntaje;
        lastScore = score;
      }

      setText(els.passedName, app.nombre_alias || '—');
      setText(els.passedRef, app.referencia || '—');
      setText(els.passedScore, score === null ? 'Aprobada' : score + '%');

      if (els.passedEyebrow) {
        els.passedEyebrow.textContent = isMobile
          ? 'Evaluación aprobada · descarga solo en PC'
          : 'Evaluación aprobada';
      }
      if (els.passedLead) {
        els.passedLead.textContent = isMobile
          ? 'Superaste la evaluación técnica. El panel de empleado es exclusivo de PC / Escritorio: abre este mismo enlace desde un ordenador para descargar el paquete real.'
          : 'Superaste la evaluación técnica. Ya puedes descargar el paquete real del panel de empleado para PC / Escritorio. El enlace es personal y de un solo uso.';
      }
      if (els.passedStatusLabel) {
        els.passedStatusLabel.textContent = isMobile
          ? 'Aprobado · descarga solo en PC'
          : 'Habilitado para descarga';
      }

      if (els.mobilePassedNotice) els.mobilePassedNotice.hidden = !isMobile;
      if (els.passedDesktopActions) els.passedDesktopActions.hidden = isMobile;
      if (els.passedMobileActions) els.passedMobileActions.hidden = !isMobile;

      if (els.employeeDownload) {
        els.employeeDownload.classList.remove('is-used');
        els.employeeDownload.removeAttribute('aria-disabled');

        var downloadUrl = typeof payload.download_url === 'string' ? payload.download_url : '';
        var safeUrl = !isMobile && downloadUrl.indexOf('/api/descargar/empleado?token=') === 0
          ? downloadUrl
          : '';

        if (safeUrl) {
          els.employeeDownload.hidden = false;
          els.employeeDownload.dataset.used = 'false';
          els.employeeDownload.setAttribute('href', apiUrl(safeUrl));
          els.employeeDownload.setAttribute('download', '');
          if (els.employeeDownloadLabel) {
            els.employeeDownloadLabel.textContent = 'Descargar panel de empleado (.zip)';
          }
          if (els.employeeDownloadNote) {
            var noteText = els.employeeDownloadNote.querySelector('span');
            if (noteText) noteText.textContent = DOWNLOAD_NOTE_DEFAULT;
          }
        } else {
          clearEmployeeDownload();
        }
      }

      setPanel('passed');
    }

    function renderFailed(result) {
      var payload = result || {};
      var app = currentApplication || {};
      var minimum = Number(payload.passing_score) || 70;
      var score = typeof payload.puntaje === 'number' ? payload.puntaje : 0;

      setText(els.failedName, app.nombre_alias || '—');
      setText(els.failedRef, app.referencia || '—');
      setText(els.failedScore, score + '%');
      setText(els.failedMin, minimum + '%');

      if (els.failedLead) {
        var hits = Number(payload.aciertos);
        var total = Number(payload.total);
        if (Number.isFinite(hits) && Number.isFinite(total) && total > 0) {
          els.failedLead.textContent = 'La evaluación no alcanzó el puntaje mínimo (' + hits + ' de ' + total +
            ' respuestas correctas). El acceso quedó bloqueado y no hay ningún enlace de descarga disponible.';
        } else {
          els.failedLead.textContent = 'La evaluación no alcanzó el puntaje mínimo. El acceso quedó bloqueado y no hay ningún enlace de descarga disponible.';
        }
      }

      // Nunca debe quedar un enlace de descarga accesible tras suspender.
      clearEmployeeDownload();
      if (els.passedDesktopActions) els.passedDesktopActions.hidden = true;

      setPanel('failed');
    }

    function loadActivation() {
      if (!tokenIsValid) {
        if (rawToken === null || token === '') {
          showInvalid(
            'No encontramos ningún token de activación en la dirección. Abre el enlace completo que recibiste por correo o solicita uno nuevo al administrador (admin0).',
            { retry: false }
          );
        } else {
          showInvalid(
            'El token incluido en la dirección no tiene un formato reconocido. Comprueba que copiaste el enlace completo, sin caracteres de más ni de menos.',
            { retry: false }
          );
        }
        return;
      }

      setPanel('loading');

      fetchJson(apiUrl('/api/activar?token=' + encodeURIComponent(token)))
        .then(function (result) {
          if (!result.ok) {
            var fallback = result.status === 404
              ? 'El enlace de activación no existe o ya no es válido.'
              : 'No se pudo comprobar el enlace de activación.';
            applyFailure(apiErrorFrom(result.payload, fallback), result.status);
            return;
          }

          var payload = result.payload;
          if (!payload || payload.ok !== true) {
            showInvalid('El servidor NEXUS devolvió una respuesta no válida al comprobar el enlace.', {
              eyebrow: 'Sin conexión',
              title: 'No se pudo comprobar el enlace',
              retry: true
            });
            return;
          }

          currentDevice = payload.device === 'mobile' ? 'mobile' : 'desktop';
          currentApplication = payload.application || {};

          if (payload.estado === 'autorizado') {
            lastScore = null;
            renderPassed(payload);
            return;
          }

          if (payload.estado === 'evaluacion_pendiente' && payload.evaluation &&
              Array.isArray(payload.evaluation.questions) && payload.evaluation.questions.length) {
            renderQuiz(payload);
            return;
          }

          showInvalid('El estado del enlace no permite continuar. Solicita a Admin 0 que revise tu solicitud.', {
            retry: true
          });
        })
        .catch(function () {
          showInvalid(
            'No se pudo contactar con el servidor NEXUS. Comprueba tu conexión e inténtalo de nuevo.',
            { eyebrow: 'Sin conexión', title: 'No se pudo comprobar el enlace', retry: true }
          );
        });
    }

    if (els.retry) {
      els.retry.addEventListener('click', function () {
        loadActivation();
      });
    }

    if (els.quizQuestions) {
      els.quizQuestions.addEventListener('change', function (event) {
        var target = event.target;
        if (!target || !target.name) return;
        var fieldset = target.closest ? target.closest('.quiz-question') : null;
        if (fieldset && fieldset.classList.contains('is-invalid')) {
          markQuestionInvalid(fieldset, false, '');
        }
        hideQuizAlert();
      });
    }

    if (els.quizForm) {
      els.quizForm.addEventListener('submit', function (event) {
        event.preventDefault();
        if (quizBusy) return;

        hideQuizAlert();
        var answers = {};
        var missing = [];

        quizQuestions.forEach(function (question, index) {
          var qid = question && question.id ? String(question.id) : 'q' + (index + 1);
          var fieldset = els.quizQuestions
            ? els.quizQuestions.querySelector('[data-question-id="' + qid + '"]')
            : null;
          var selected = els.quizQuestions
            ? els.quizQuestions.querySelector('input[name="' + qid + '"]:checked')
            : null;

          if (!selected) {
            missing.push(fieldset);
            markQuestionInvalid(fieldset, true, 'Selecciona una opción para esta pregunta.');
            return;
          }
          markQuestionInvalid(fieldset, false, '');
          answers[qid] = parseInt(selected.value, 10);
        });

        if (missing.length) {
          showQuizAlert(
            'Responde las ' + quizQuestions.length + ' preguntas antes de enviar la evaluación. Faltan ' + missing.length + '.'
          );
          var firstFieldset = missing[0];
          if (firstFieldset) {
            if (typeof firstFieldset.scrollIntoView === 'function') {
              firstFieldset.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
            }
            var firstInput = firstFieldset.querySelector('input');
            if (firstInput) {
              try {
                firstInput.focus({ preventScroll: true });
              } catch (error) {
                firstInput.focus();
              }
            }
          }
          return;
        }

        quizBusy = true;
        setQuizSubmitting(true);

        fetchJson(apiUrl('/api/evaluacion/validar'), {
          method: 'POST',
          body: { token: token, respuestas: answers }
        })
          .then(function (result) {
            quizBusy = false;

            if (!result.ok) {
              setQuizSubmitting(false);
              var error = apiErrorFrom(result.payload, 'No se pudo corregir la evaluación. Inténtalo de nuevo.');
              if (error.code === 'INVALID_ANSWERS') {
                showQuizAlert(error.message);
                return;
              }
              if (result.status >= 500) {
                showQuizAlert('El servidor NEXUS no pudo corregir la evaluación. Inténtalo de nuevo en unos instantes.');
                return;
              }
              applyFailure(error, result.status);
              return;
            }

            var payload = result.payload;
            if (!payload || payload.ok !== true) {
              setQuizSubmitting(false);
              showQuizAlert('No se pudo corregir la evaluación. Inténtalo de nuevo.');
              return;
            }

            if (payload.aprobado === true) {
              lastScore = typeof payload.puntaje === 'number' ? payload.puntaje : null;
              renderPassed(payload);
            } else {
              renderFailed(payload);
            }
          })
          .catch(function () {
            quizBusy = false;
            setQuizSubmitting(false);
            showQuizAlert('No se pudo contactar con el servidor NEXUS. Comprueba tu conexión e inténtalo de nuevo.');
          });
      });
    }

    if (els.employeeDownload) {
      els.employeeDownload.addEventListener('click', function (event) {
        if (els.employeeDownload.dataset.used === 'true') {
          event.preventDefault();
          return;
        }
        var href = els.employeeDownload.getAttribute('href') || '';
        if (href.indexOf('/api/descargar/empleado?token=') === -1) {
          event.preventDefault();
          return;
        }
        // La navegación sigue su curso para iniciar la descarga real; el
        // servidor consume el token en cuanto atiende la petición GET.
        els.employeeDownload.dataset.used = 'true';
        window.setTimeout(function () {
          els.employeeDownload.setAttribute('aria-disabled', 'true');
          els.employeeDownload.classList.add('is-used');
          if (els.employeeDownloadLabel) {
            els.employeeDownloadLabel.textContent = 'Descarga iniciada · enlace consumido';
          }
          if (els.passedStatusLabel) {
            els.passedStatusLabel.textContent = 'Enlace consumido';
          }
          if (els.employeeDownloadNote) {
            var noteText = els.employeeDownloadNote.querySelector('span');
            if (noteText) {
              noteText.textContent = 'Este enlace ya fue consumido por la descarga. Si el archivo no se descargó, solicita a Admin 0 que emita un nuevo enlace.';
            }
          }
        }, 300);
      });
    }

    if (!started) {
      started = true;
      loadActivation();
    }
  }

  /* ------------------------------------------------------------------------
     Descargas reales: NEXUS Usuario (Móvil y PC / Escritorio)
     ------------------------------------------------------------------------ */
  function detectDesktopOS() {
    try {
      if (navigator.userAgentData && typeof navigator.userAgentData.platform === 'string') {
        var hint = navigator.userAgentData.platform.toLowerCase();
        if (hint.indexOf('win') !== -1) return 'windows';
        if (hint.indexOf('mac') !== -1 || hint.indexOf('darwin') !== -1) return 'macos';
        if (hint.indexOf('linux') !== -1 || hint.indexOf('x11') !== -1) return 'linux';
      }
    } catch (error) {
      /* Client Hints no disponibles: se usa el User-Agent. */
    }

    var ua = String(navigator.userAgent || '').toLowerCase();
    var platform = String(navigator.platform || '').toLowerCase();

    if (/iphone|ipad|ipod|android/.test(ua)) return '';
    if (ua.indexOf('windows') !== -1 || platform.indexOf('win') !== -1) return 'windows';
    if (/mac os x|macintosh/.test(ua) || platform.indexOf('mac') !== -1) return 'macos';
    if (/linux|x11|cros/.test(ua) || platform.indexOf('linux') !== -1) return 'linux';
    return '';
  }

  function initDownloads() {
    var links = $all('[data-download]');
    if (!links.length) return;

    var os = detectDesktopOS();
    var labels = { windows: 'Windows', macos: 'macOS', linux: 'Linux' };

    links.forEach(function (link) {
      var kind = link.getAttribute('data-download');
      if (kind === 'movil') {
        link.setAttribute('href', apiUrl('/api/descargar/usuario/movil'));
        return;
      }
      if (kind === 'escritorio') {
        var so = link.getAttribute('data-so') || os || 'windows';
        if (link.hasAttribute('data-primary') && os) {
          so = os;
        }
        link.setAttribute('data-so', so);
        link.setAttribute('href', apiUrl('/api/descargar/usuario/escritorio?so=' + encodeURIComponent(so)));
      }
    });

    if (os && labels[os]) {
      $all('[data-desktop-os-label]').forEach(function (node) {
        node.textContent = labels[os];
      });
      $all('[data-os]').forEach(function (item) {
        var match = item.getAttribute('data-os') === os;
        item.classList.toggle('os-item--detected', match);
        if (match) {
          var badge = $('.os-badge', item);
          if (!badge) {
            var name = $('.os-name', item);
            if (name) {
              badge = document.createElement('span');
              badge.className = 'os-badge';
              badge.textContent = 'Tu sistema';
              name.appendChild(badge);
            }
          }
        }
      });
    }
  }

  /* ------------------------------------------------------------------------
     Arranque
     ------------------------------------------------------------------------ */
  function init() {
    initMobileNav();
    initYear();
    initReveal();
    initRecruitForm();
    initActivation();
    initDownloads();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
