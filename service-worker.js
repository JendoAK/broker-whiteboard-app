const CACHE_NAME = "foodbrokerbase-20261214-contactsreview1";
const APP_SHELL = ["./print-logos/envy.png","./print-logo-library.css?v=20261118-printstudio1","./print-logo-library.js?v=20261118-printstudio1","./print-logos/margherita.jpg","./compact-storage-worker.js?v=20261106-entryspeed1","./task-icons/arrow-left.svg","./task-icons/fork-knife.svg","./task-icons/shop.svg","./task-icons/geo-alt.svg","./event-workspace-model.js?v=20261106-allforms1","./event-workspace.js?v=20261106-allforms1","./event-workspace.css?v=20261106-allforms1","./task-icons/three-dots.svg","./lead-workspace.js?v=20261207-suggestions2","./lead-workspace.css?v=20261118-operatorbadge1","./lead-assets/paper-fold.png","./task-icons/bell.svg","./task-icons/plus-circle.svg","./task-icons/box-seam.svg","./task-icons/send.svg","./task-icons/chat.svg","./task-icons/building.svg","./task-icons/truck.svg","./task-icons/fire.svg","./task-icons/circle.svg","./task-icons/circle-fill.svg","./task-icons/printer.svg","./task-icons/paperclip.svg","./task-icons/pencil-square.svg","./task-icons/box-arrow-up-right.svg","./task-icons/x-lg.svg","./task-icons/plus-lg.svg","./task-icons/floppy.svg","./task-icons/archive.svg","./task-icons/list-task.svg","./task-icons/sun.svg","./task-icons/calendar-event.svg","./task-icons/star.svg","./task-icons/calendar-week.svg","./task-icons/check-circle.svg","./task-icons/file-earmark.svg","./task-icons/arrow-repeat.svg","./task-icons/people.svg","./todo-workspace.css?v=20261105-plannedfilters1","./todo-workspace.js?v=20261105-durableedits3","./task-date-parser.js?v=20261106-entryspeed1","./print-logos/sysco-reliance-20261103.png","./print-logos/sysco-riserva-20261103.png","./print-logos/sysco-wholesome-farms-20261103.png","./print-logos/sysco-casa-solana-20261103.png","./print-logos/sysco-arrezzio-20261103.png","./print-logos/sysco-portico-20261103.png","./print-logos/tasty-brands.png","./print-logos/proview.png","./print-logos/brookwood-farms.png","./print-logos/froot-jooce.png","./print-logos/albies.png","./print-logos/snyders-lance.png","./print-logos/thats-it.png","./print-logos/block-barrel.png","./sample-sync-recovery.js?v=20261113-samplestorm1","./sample-sync-recovery.css?v=20261102-samplerecovery1","./support-samples.js?v=20261104-syncfix1","./support-samples.css?v=20261102-supportsamples1","./print-logos/alaska-chip-company.png","./print-logos/avieta.png","./print-logos/dawn-foods.png","./print-logos/dyma-brands.webp","./print-logos/longhorn-bbq.png","./print-center-navigation.css?v=20261118-eventprint2","./contact-directory-model.js?v=20261029-contactcards1","./support-directory.js?v=20261207-suggestions2","./support-directory.css?v=20261029-contactcards1","./team-print-center.css?v=20261103-printgroups1","./team-print-center-template.js?v=20261118-eventprint2","./team-print-center.js?v=20261208-productsearch1","./product-bag-labels.js?v=20261026-nooutlines1","./product-print-logos.js?v=20261201-maiyavendors1","./product-support-labels.js?v=20261208-productsearch1","./vendor-logos/ajinomoto.png","./vendor-logos/aquastar.webp","./print-logos/sysco-arrezzio.png","./vendor-logos/backpack-yogurt.png","./print-logos/word-baker-boy.png","./print-logos/sysco-block-and-barrel.png","./print-logos/word-brakebush.jpeg","./vendor-logos/campbells-foodservice.png","./print-logos/sysco-casa-solana.png","./print-logos/usf-cattlemans-selection.webp","./print-logos/usf-chefs-line.webp","./print-logos/word-cj-schwans.png","./print-logos/usf-cross-valley-farms.webp","./vendor-logos/dakota-growers.png","./print-logos/usf-del-pasado.webp","./vendor-logos/delizza.png","./print-logos/usf-devonshire-bake-shop.webp","./vendor-logos/es-foods.png","./vendor-logos/foster-farms.png","./vendor-logos/general-mills.webp","./print-logos/usf-glenview-farms.webp","./vendor-logos/grain-craft.png","./vendor-logos/grecian-delight-kronos.png","./print-logos/usf-harbor-banks-seafood.webp","./print-logos/usf-harvest-value.webp","./print-logos/usf-hilltop-hearth.webp","./vendor-logos/idahoan.png","./vendor-logos/kerry.png","./vendor-logos/kings-command.png","./vendor-logos/knouse-foods.png","./print-logos/usf-metro-deli.webp","./vendor-logos/michael-foods.png","./print-logos/word-mollys-kitchen.jpeg","./print-logos/usf-mollys-kitchen.webp","./print-logos/usf-monarch.webp","./print-logos/usf-monogram.webp","./print-logos/usf-monogram_clean_force_logo.webp","./vendor-logos/mount-franklin-foods.png","./vendor-logos/nestle.png","./vendor-logos/pacific-coast-producers.png","./print-logos/usf-pacific-jade.webp","./print-logos/word-papettis.png","./print-logos/usf-patuxent-farms.png","./print-logos/sysco-portico.png","./print-logos/sysco-riserva.png","./print-logos/usf-rituals.webp","./print-logos/usf-roseli.png","./print-logos/usf-rykoff-sexton.webp","./vendor-logos/saputo.png","./vendor-logos/simplot.png","./print-logos/word-simplot.png","./print-logos/word-roastworks.jpeg","./vendor-logos/smithfield.png","./vendor-logos/soules-foods.png","./print-logos/usf-stock-yards.webp","./vendor-logos/super-bakery.png","./print-logos/usf-superior.webp","./print-logos/sysco-sysco-classic.png","./print-logos/sysco-sysco-premium.png","./print-logos/sysco-sysco-reliance.png","./vendor-logos/the-cheesecake-factory.png","./print-logos/usf-thirster.webp","./vendor-logos/trident-seafoods.png","./print-logos/usf-valu-plus.webp","./vendor-logos/ventura-foods.jpg","./vendor-logos/westminster-bakers.png","./print-logos/sysco-wholesome-farms.png","./stock-list-upload-template.xlsx","./vendor-directory.css?v=20261023-vendors1","./vendor-directory.js?v=20261201-maiyavendors1","./vendor-logos/wheat-montana-stone-ground.png","./mobile-layout.css?v=20261026-printnav1", "./mobile-layout.js?v=20261023-mobile1","./quality-sales-logo.png","./quality-sales.css?v=20261023-qualitysales1","./account-settings.css?v=20261023-account1","./settings-menu.css?v=20261023-account1","./settings-menu.js?v=20261105-smoothsave1","./product-support.html","./product-support.js?v=20261208-productsearch1","./product-support.css?v=20261103-printgroups1","./workspace-preferences.js?v=20261208-workspacechoice1","./workspace-preferences.css?v=20261208-workspacechoice1","./visit-panels.css?v=20261211-lastvisit1","./us-foods-logo.svg","./operator-products.css?v=20261022-operatorcompact1","./product-catalog.js?v=20261211-visitfavorites1","./event-products.css?v=20261022-eventease1", "./save-status.js?v=20261109-samplesync1", "./save-status.css?v=20261022-savestatus1", "./event-agenda.js?v=20261022-eventease1","./event-agenda.css?v=20261022-compactfilters1","./window-layout.css?v=20260930-windows1","./table-planner.js?v=20260930-planner14","./table-planner.css?v=20260930-planner14","./table-planner.html?v=20260930-planner14","./editing-stability.js?v=20260930-planner14","./foodshow-layout.js?v=20261211-lastvisit1", "./foodshow-layout.css?v=20260929-foodshow8",
  "./manager-overview.js?v=20260918-managersettings1",
  "./manager-overview.css?v=20260918-manager1",
  "./todo-drag.js?v=20260917-todopointer1",
  "./copy-email.js?v=20261023-qualitysales1",
  "./time-picker.js?v=20260917-time1",
  "./time-picker.css?v=20260917-time1",
  "./vendor/lz-string.js?v=1.5.0",
  "./compact-storage.js?v=20261106-entryspeed1",
  "./todo-archive.js?v=20260909-todoarchive1",
  "./todo-archive.css?v=20260909-todoarchive1",
  "./lead-products.css?v=20260909-leadcompact1",
  "./k12-stock.js?v=20261208-productsearch1",
  "./k12-stock.css?v=20260909-crossstock1",
  "./team-initials.js?v=20261105-durableedits3",
  "./team-work-view.css?v=20260909-activity1",
  "./action-buttons.css?v=20260909-trashicons1",
  "./action-buttons.js?v=20260911-singletrash1",
  "./contacts-layout.css?v=20261214-contactsreview1",
  "./people-contacts.js?v=20261214-contactsreview1",
  "./",
  "./index.html",
  "./styles.css?v=20261208-productsearch1",
  "./market-events.js?v=20261105-worksync1",
  "./personal-visit-calendar.js?v=20261105-worksync1",
  "./calendar-holidays.js?v=20261105-worksync1",
  "./cloud-work-sync.js?v=20261105-durableedits3",
  "./last-visit.js?v=20261211-lastvisit1",
  "./market-call-editor.js?v=20261211-lastvisit1",
  "./team-work-view.js?v=20260918-manager1", "./app.js?v=20261214-dayactions1",
  "./my-day.js?v=20261214-dayactions1", "./sample-follow-ups.js?v=20261214-dayactions1", "./my-day.css?v=20261214-dayactions1",
  "./market-week-calendar.js?v=20260918-callaudit1",
  "./market-operator-conversion.js?v=20261022-operatorcompact1",
  "./testkitchen-layout.js?v=20261022-productdedupe1",
  "./vendor-visit-print.js?v=20261103-logobatch1",
  "./market-visit-favorites.js?v=20261211-visitfavorites1",
  "./market-visit-layout.js?v=20261211-lastvisit1",
  "./supabase-config.js",
  "./main-workspace-loader.js?v=20261208-workspacechoice1",
  "./supabase-auth.js?v=20261023-qualitysales1",
  "./manifest.webmanifest",
  "./broker-whiteboard-logo.png",
  "./pwa-icon-192.png",
  "./pwa-icon-512.png",
  "./linford-logo.svg",
  "./sysco-logo.png?v=20260917-official1",
  "./vendor-logos/pierce-cartwright.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  // Authenticated cloud responses must never be stored in the shared static cache.
  const requestUrl = new URL(event.request.url);
  if (!["http:", "https:"].includes(requestUrl.protocol) || requestUrl.origin !== self.location.origin || event.request.headers.has("authorization")) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});



