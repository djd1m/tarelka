window.FEATURE_BOARD_DATA = {
  "schema_version": "tarelka-feature-board/1",
  "snapshot_at": "2026-12-09T18:41:35.523909+00:00",
  "source_commit": "b65a65e19265af0d0cc20900106697dd6c74969e",
  "period": {
    "from": "2026-12-02",
    "to": "2026-12-09",
    "timezone": "Etc/UTC",
    "label": "2–9 декабря 2026"
  },
  "frozen": true,
  "refresh_before_publication": [],
  "summary": "Основной сценарий и обновлённый дневник работают. PWA и напоминания проектируются; настоящий платный запуск ещё требует подготовки.",
  "status_labels": {
    "live": "Опубликовано",
    "ready": "Готово к выпуску",
    "in_progress": "В работе",
    "design": "Проектирование",
    "backlog": "Бэклог",
    "blocked": "Нужна подготовка",
    "unknown": "Не подтверждено"
  },
  "features": [
    {
      "id": "capture-recognition",
      "title": "Фото → состав и калории",
      "outcome": "Получить состав, порции и БЖУ с видимым источником справочника.",
      "status": "live",
      "evidence": [
        {
          "path": "openspec/changes/pro-access-and-usage-analytics/verification.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/openspec/changes/pro-access-and-usage-analytics/verification.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-08",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/operations/food-matching-fix-2026-12-02.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/food-matching-fix-2026-12-02.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-02",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Продолжать наблюдение за качеством сопоставления и фактическими расходами.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Результат не является гарантией точного восстановления рецепта; неизвестные продукты не подменяются нулём."
      ]
    },
    {
      "id": "result-sharing",
      "title": "Результат и карточка для отправки",
      "outcome": "Узнать блюдо по фотографии и поделиться аккуратной карточкой без дублирования текста.",
      "status": "live",
      "evidence": [
        {
          "path": "docs/operations/web-diary-and-miniapp-release-2026-12-09.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/web-diary-and-miniapp-release-2026-12-09.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/operations/share-card-layout-2026-12-02.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/share-card-layout-2026-12-02.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-02",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Собирать обратную связь по реальным карточкам.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Звёздочка отмечает продукт; числовая плотность калорий пользователю не выводится."
      ]
    },
    {
      "id": "diary-photos",
      "title": "Дневник с фотографиями",
      "outcome": "Просматривать блюда, реальные итоги и стрик выбранного дня в новом оформлении.",
      "status": "live",
      "evidence": [
        {
          "path": "docs/operations/diary-dark-theme-release-2026-12-09.md",
          "url": "https://github.com/djd1m/tarelka/blob/0f2aad2f1d8fe51b67c3e45bc964d9dadcf6220c/docs/operations/diary-dark-theme-release-2026-12-09.md",
          "commit": "0f2aad2f1d8fe51b67c3e45bc964d9dadcf6220c",
          "date": "2026-12-09",
          "note": "Публичный отчёт о выпуске; опубликовано и проверено18:35UTC."
        },
        {
          "path": "docs/features/diary-dark-theme/05_completion.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/features/diary-dark-theme/05_completion.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/features/diary-dark-theme/01_specification.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/features/diary-dark-theme/01_specification.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Собирать обратную связь по опубликованному дневнику; отметки дат остаются отдельным бэклогом.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Сам дневник уже существует; live подтверждён для нового тёмного UI и превью фотографий.",
        "Фото в S3 само по себе не создаёт запись: требуется действие «в дневник»."
      ],
      "roadmap_id": "diary-dark-theme",
      "roadmap_status": "done"
    },
    {
      "id": "web-telegram-auth",
      "title": "Вход и продолжение в браузере",
      "outcome": "Войти через Telegram и продолжить пользоваться тем же веб-приложением.",
      "status": "live",
      "evidence": [
        {
          "path": "docs/operations/web-diary-and-miniapp-release-2026-12-09.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/web-diary-and-miniapp-release-2026-12-09.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/operations/gallery-and-telegram-login-2026-12-09.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/gallery-and-telegram-login-2026-12-09.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Проверять реальные пользовательские сценарии входа и галереи.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "WebKit-эмуляция не равна проверке на физическом iPhone.",
        "Чтение своих результатов между устройствами работает; правка, sharing и Лента ещё требуют исходной сессии."
      ]
    },
    {
      "id": "domain-storage-legal",
      "title": "Домен, документы и хранение",
      "outcome": "Открывать приложение на тарелка.site, видеть юридические документы и сохранять фотографии приватно.",
      "status": "live",
      "evidence": [
        {
          "path": "docs/operations/web-diary-and-miniapp-release-2026-12-09.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/web-diary-and-miniapp-release-2026-12-09.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/operations/cloudru-s3.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/cloudru-s3.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/legal/revision-2026-12-02.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/legal/revision-2026-12-02.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-02",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "LICENSE",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/LICENSE",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-07",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Поддерживать актуальные ссылки и операционные проверки.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Инструкция по S3 не сама по себе доказывает конкретное состояние бакета; статус опирается также на опубликованные проверки приложения."
      ]
    },
    {
      "id": "lenta-cart",
      "title": "Корзина продуктов в Ленте",
      "outcome": "Выбрать магазин, похожие продукты и получить ссылку на корзину.",
      "status": "live",
      "evidence": [
        {
          "path": "features/lenta-shopping/08_qe_report.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/features/lenta-shopping/08_qe_report.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-02",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "features/lenta-shopping/cjm.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/features/lenta-shopping/cjm.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-02",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Наблюдать путь до открытия корзины и отказы ассортимента.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Покупка, оплата и доставка происходят в Ленте.",
        "Созданная корзина не доказывает покупку; партнёрский доход магазина не подключён."
      ]
    },
    {
      "id": "free-trial-pro",
      "title": "Разовая проба и подписка",
      "outcome": "Получить 10 бесплатных попыток за всё время и видеть условия Pro.",
      "status": "live",
      "evidence": [
        {
          "path": "docs/operations/diary-dark-theme-release-2026-12-09.md",
          "url": "https://github.com/djd1m/tarelka/blob/0f2aad2f1d8fe51b67c3e45bc964d9dadcf6220c/docs/operations/diary-dark-theme-release-2026-12-09.md",
          "commit": "0f2aad2f1d8fe51b67c3e45bc964d9dadcf6220c",
          "date": "2026-12-09",
          "note": "Публичный отчёт о выпуске; опубликовано и проверено18:35UTC."
        },
        {
          "path": "packages/db/migrations/017_lifetime_free_trial.sql",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/packages/db/migrations/017_lifetime_free_trial.sql",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "apps/web/app/pro/page.tsx",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/web/app/pro/page.tsx",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/features/diary-dark-theme/05_completion.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/features/diary-dark-theme/05_completion.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Следить за фактическим списанием и понятностью перехода к Pro.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Pro-доступ уже есть; разовый Free-бюджет и постоянный пункт подписки теперь опубликованы.",
        "Счёт идёт по попыткам, а не только успешным фото. Реальная оплата — отдельный заблокированный контур."
      ],
      "roadmap_id": "lifetime-free-trial",
      "roadmap_status": "done"
    },
    {
      "id": "usage-analytics",
      "title": "Наблюдаемость расхода и воронок",
      "outcome": "Владельцу видеть фактический usage и переходы Pro/Ленты.",
      "status": "live",
      "evidence": [
        {
          "path": "openspec/changes/pro-access-and-usage-analytics/verification.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/openspec/changes/pro-access-and-usage-analytics/verification.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-08",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Накопить репрезентативные данные; не выдавать ранние события за прибыль или retention.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Отсутствующие исторические данные остаются неизвестными.",
        "Открытие корзины и checkout не означают покупку или успешную оплату."
      ]
    },
    {
      "id": "telegram-support",
      "title": "Поддержка через Telegram",
      "outcome": "Одним нажатием обратиться в отдельный бот поддержки.",
      "status": "live",
      "evidence": [
        {
          "path": "apps/web/app/support/route.ts",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/web/app/support/route.ts",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "apps/web/app/legal/site-footer.tsx",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/web/app/legal/site-footer.tsx",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Проверять доступность бота; выделенный Libredesk остаётся будущим этапом.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Это переход в Telegram, не внедрённый helpdesk Libredesk."
      ]
    },
    {
      "id": "live-payments",
      "title": "Настоящие платежи",
      "outcome": "Покупать подписку с корректными чеками, продлением и обработкой возвратов.",
      "status": "blocked",
      "evidence": [
        {
          "path": "openspec/changes/pro-access-and-usage-analytics/verification.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/openspec/changes/pro-access-and-usage-analytics/verification.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-08",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "apps/api/src/payments/yookassa.ts",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/api/src/payments/yookassa.ts",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "apps/api/src/routes/payments-webhook.ts",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/api/src/routes/payments-webhook.ts",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "apps/api/src/renewals/renew.ts",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/api/src/renewals/renew.ts",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Доработать чеки и возвраты, согласовать ручное продление или отдельный сценарий автосписаний, затем проверить live-настройки.",
      "dependencies": [
        "verified-payment-configuration",
        "payment-code-corrections"
      ],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Платёжный контур существует, но текущий подтверждённый режим fake.",
        "Настройки кабинета продавца не доказывают включение настоящего приёма денег."
      ]
    },
    {
      "id": "partner-dashboard",
      "title": "Партнёрский кабинет: доработка",
      "outcome": "Партнёру получать собственную ссылку и достоверно видеть свою воронку и баланс.",
      "status": "backlog",
      "evidence": [
        {
          "path": "apps/api/src/routes/earnings.ts",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/api/src/routes/earnings.ts",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "apps/api/src/routes/partner.ts",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/apps/api/src/routes/partner.ts",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/operations/partner-journey.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/operations/partner-journey.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Разобрать обнаруженные расхождения: ссылка в кабинете, атрибуция событий, полные суммы и сохранение партнёра.",
      "dependencies": [],
      "existing_in_product": true,
      "scope": "recent_improvement",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Базовые коды, атрибуция и леджер реализованы ранее.",
        "Текущая карточка — про необходимые исправления; автоматические выплаты не объявляются готовыми."
      ]
    },
    {
      "id": "pwa-install-push",
      "title": "PWA и добровольные напоминания",
      "outcome": "Добавить узнаваемую иконку и возвращаться к учёту еды в удобное время.",
      "status": "design",
      "evidence": [
        {
          "path": "docs/features/pwa-install-and-reminders/cjm.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/features/pwa-install-and-reminders/cjm.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        },
        {
          "path": "docs/backlog/pwa-install-and-meal-reminders.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/backlog/pwa-install-and-meal-reminders.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Утвердить CJM, иконку, экраны установки и управления напоминаниями.",
      "dependencies": [
        "prototype-approval",
        "push-platform-design"
      ],
      "existing_in_product": false,
      "scope": "new_capability",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Manifest и базовые иконки уже есть; Web Push и расписание не реализованы.",
        "Часы и частота в мокапах — предложения, не утверждённые настройки."
      ],
      "roadmap_id": "pwa-install-and-reminders",
      "roadmap_status": "planned"
    },
    {
      "id": "email-verification",
      "title": "Подтверждённая почта через Resend",
      "outcome": "Безопасно подтверждать email и пользоваться аккаунтом в PWA.",
      "status": "backlog",
      "evidence": [
        {
          "path": "docs/backlog/pwa-email-verification-resend.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/backlog/pwa-email-verification-resend.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Спроектировать и реализовать подтверждение по образцу Clipmkr, включая переход Safari ↔ PWA.",
      "dependencies": [
        "resend-sending-domain",
        "email-verification-design"
      ],
      "existing_in_product": false,
      "scope": "new_capability",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Вход по почте с паролем уже есть; подтверждения email и интеграции Resend ещё нет.",
        "Установка PWA не должна требовать обязательной регистрации."
      ],
      "roadmap_id": "pwa-email-verification-resend",
      "roadmap_status": "planned"
    },
    {
      "id": "calendar-photo-markers",
      "title": "Дни с фотографиями в календаре",
      "outcome": "Сразу находить даты, когда добавлялись фотографии еды.",
      "status": "backlog",
      "evidence": [
        {
          "path": "docs/backlog/calendar-food-photo-markers.md",
          "url": "https://github.com/djd1m/tarelka/blob/8a38ce7911ceb98b5c52968ec3a124f762997cb9/docs/backlog/calendar-food-photo-markers.md",
          "commit": "8a38ce7911ceb98b5c52968ec3a124f762997cb9",
          "date": "2026-12-09",
          "note": "Исходник или опубликованный отчёт; доказательство ограничено его содержимым."
        }
      ],
      "next_action": "Утвердить символ, семантику даты и доступный календарный компонент.",
      "dependencies": [],
      "existing_in_product": false,
      "scope": "new_capability",
      "owner": null,
      "priority_source": "Порядок не является утверждённым приоритетом владельца.",
      "limitations": [
        "Это отдельная задача; новое оформление дневника её не реализует."
      ]
    }
  ],
  "next_recommendations": [
    {
      "id": "approve-pwa",
      "title": "Утвердить PWA-иконку и путь напоминаний",
      "kind": "owner_requested_design",
      "feature_ids": [
        "pwa-install-push",
        "email-verification"
      ]
    },
    {
      "id": "prepare-payments",
      "title": "Подготовить настоящий платный запуск",
      "kind": "proposal_not_committed_date",
      "feature_ids": [
        "live-payments"
      ]
    },
    {
      "id": "improve-partners",
      "title": "Доработать партнёрский кабинет и учёт",
      "kind": "proposal_not_committed_date",
      "feature_ids": [
        "partner-dashboard"
      ]
    }
  ],
  "timeline": [
    {
      "date": "2026-12-02",
      "title": "S3, документы, Requesty и корзины Ленты",
      "commits": [
        "8b51e7f",
        "01b7299",
        "061c51e"
      ],
      "note": "Проверяемые возможности без утверждения о покупке в магазине."
    },
    {
      "date": "2026-12-07",
      "title": "Лицензия приведена к Clipmkr",
      "commits": [
        "b155533"
      ],
      "note": "Elastic License 2.0; это не метрика готовности продукта."
    },
    {
      "date": "2026-12-08",
      "title": "Сохранение Pro-доступа и фактический usage",
      "commits": [
        "e70eaa7",
        "717861e",
        "72ac26c"
      ],
      "note": "Реальные деньги при проверке не списывались."
    },
    {
      "date": "2026-12-09",
      "title": "Веб-вход, галерея, карточка и безопасный дневник",
      "commits": [
        "de8b77c",
        "dae94be",
        "a888864",
        "d43d329",
        "1232b3c"
      ],
      "note": "Новый photo/dark UI и разовая проба отмечаются отдельно до release receipt."
    },
    {
      "date": "2026-12-09",
      "title": "Опубликованы дневник с фото и 10 разовых бесплатных попыток",
      "commits": [
        "857f770",
        "0f2aad2f1d8fe51b67c3e45bc964d9dadcf6220c"
      ],
      "note": "Публикация и публичные проверки подтверждены отчётом релиза18:35UTC."
    }
  ],
  "interpretation": {
    "counts": "Число карточек в этом выбранном реестре, не процент готовности проекта.",
    "legacy_roadmap": "11 done исходного MVP — исторический технический план. Новый roadmap добавляет выполненные дневник/пробу и planned PWA/email; ни одна из этих меток сама по себе не доказывает live-готовность всех контуров.",
    "priorities": "Три следующих шага отражают активные поручения и предложение исследования; будущие сроки не обещаны.",
    "owners": "Персональные ответственные для задач не утверждены, owner=null.",
    "private_exclusions": "Приватные выводы по экономике, конверсии, ценовым гипотезам и окупаемости не включаются."
  },
  "release_verified_at": "2026-12-09T18:35:00Z",
  "application_source_commit": "857f770a7052db4dff1c36bcf01b4ad581618a67",
  "frozen_at": "2026-12-09T18:41:35.523909+00:00",
  "roadmap_source": {
    "path": ".claude/feature-roadmap.json",
    "commit": "b65a65e19265af0d0cc20900106697dd6c74969e",
    "url": "https://github.com/djd1m/tarelka/blob/b65a65e19265af0d0cc20900106697dd6c74969e/.claude/feature-roadmap.json",
    "entry_count": 15,
    "note": "Технический lifecycle roadmap и опубликованность продуктовых контуров — разные оси."
  }
};
