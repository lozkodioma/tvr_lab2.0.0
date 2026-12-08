// 1. Конфігурація та константи застосунку
const API_BASE_URL = "https://v2.jokeapi.dev/joke";
const SAFE_FLAGS = "blacklistFlags=nsfw,racist,sexist,explicit";
const MIN_JOKES = 1;
const MAX_JOKES = 10;
const AUTO_REFRESH_MS = 30000;

// 2. Посилання на елементи DOM
const countInput = document.getElementById("countInput");
const countError = document.getElementById("countError");
const categorySelect = document.getElementById("categorySelect");
const generateBtn = document.getElementById("generateBtn");
const autoRefreshToggle = document.getElementById("autoRefreshToggle");
const autoRefreshStatus = document.getElementById("autoRefreshStatus");
const statusBar = document.getElementById("statusBar");
const jokesContainer = document.getElementById("jokesContainer");

// 3. Допоміжні функції для валідації та рядка статусу
function getValidatedCount() {
    const rawValue = countInput.value.trim();
    const parsed = Number(rawValue);

    if (!rawValue || !Number.isInteger(parsed) || parsed < MIN_JOKES || parsed > MAX_JOKES) {
        countInput.classList.add("input-error");
        countError.textContent = `Введіть ціле число від ${MIN_JOKES} до ${MAX_JOKES}.`;
        return null;
    }

    countInput.classList.remove("input-error");
    countError.textContent = "";
    return parsed;
}

function setStatus(message, isError = false) {
    statusBar.textContent = message;
    statusBar.classList.toggle("status-error", isError);
}

function formatCurrentTime() {
    return new Date().toLocaleTimeString("uk-UA");
}

// 4. Функції динамічного створення та оновлення карток у DOM
function createLoadingCard(index) {
    const card = document.createElement("article");
    card.className = "joke-card card-loading";

    const header = document.createElement("div");
    header.className = "joke-card-header";

    const numberEl = document.createElement("span");
    numberEl.className = "joke-number";
    numberEl.textContent = `Жарт #${index}`;

    const badge = document.createElement("span");
    badge.className = "joke-badge badge-loading";
    badge.textContent = "Завантаження...";

    header.append(numberEl, badge);

    const body = document.createElement("div");
    body.className = "joke-body";

    const loadingText = document.createElement("p");
    loadingText.className = "joke-loading-text";
    loadingText.textContent = "Очікуємо відповідь від JokeAPI...";
    body.append(loadingText);

    const meta = document.createElement("div");
    meta.className = "joke-meta";
    meta.textContent = "Статус: виконується запит";

    card.append(header, body, meta);
    return card;
}

function renderJokeSuccess(card, jokeData) {
    card.className = "joke-card";

    const badge = card.querySelector(".joke-badge");
    badge.className = "joke-badge badge-success";
    badge.textContent = jokeData.category || "Joke";

    const body = card.querySelector(".joke-body");
    body.innerHTML = "";

    if (jokeData.type === "single") {
        const jokeText = document.createElement("p");
        jokeText.textContent = jokeData.joke;
        body.append(jokeText);
    } else {
        const setupEl = document.createElement("p");
        setupEl.className = "joke-setup";
        setupEl.textContent = jokeData.setup;

        const deliveryEl = document.createElement("p");
        deliveryEl.className = "joke-delivery";
        deliveryEl.textContent = jokeData.delivery;

        body.append(setupEl, deliveryEl);
    }

    const meta = card.querySelector(".joke-meta");
    const typeLabel = jokeData.type === "single" ? "однорядковий" : "двочастинний";
    meta.textContent = `ID: ${jokeData.id} | Тип: ${typeLabel} | Отримано о ${formatCurrentTime()}`;
}

function renderJokeError(card, errorMessage) {
    card.className = "joke-card card-error";

    const badge = card.querySelector(".joke-badge");
    badge.className = "joke-badge badge-error";
    badge.textContent = "Помилка";

    const body = card.querySelector(".joke-body");
    body.innerHTML = "";

    const errorEl = document.createElement("p");
    errorEl.className = "joke-error-text";
    errorEl.textContent = `Не вдалося завантажити жарт: ${errorMessage}`;
    body.append(errorEl);

    const meta = card.querySelector(".joke-meta");
    meta.textContent = `Помилка запиту о ${formatCurrentTime()}`;
}

// 5. Асинхронні запити до JokeAPI (fetch + async/await + try...catch)
async function fetchSingleJoke(category, signal) {
    const url = `${API_BASE_URL}/${encodeURIComponent(category)}?${SAFE_FLAGS}`;
    const response = await fetch(url, { signal });

    if (!response.ok) {
        throw new Error(`HTTP ${response.status} (${response.statusText || "помилка сервера"})`);
    }

    const data = await response.json();

    if (data.error) {
        throw new Error(data.message || "Сервіс повернув помилку");
    }

    return data;
}

async function loadJokeIntoCard(card, category, signal) {
    try {
        const jokeData = await fetchSingleJoke(category, signal);
        renderJokeSuccess(card, jokeData);
        return jokeData;
    } catch (error) {
        if (error.name === "AbortError") {
            throw error;
        }
        renderJokeError(card, error.message);
        throw error;
    }
}

// 6. Потік для запуску N незалежних запитів із підтримкою скасування через switchMap
function createJokesBatchObservable(count, category, sourceLabel) {
    const { Observable } = rxjs;

    return new Observable((subscriber) => {
        const controller = new AbortController();
        const { signal } = controller;

        jokesContainer.innerHTML = "";
        const cards = [];

        for (let i = 1; i <= count; i++) {
            const card = createLoadingCard(i);
            cards.push(card);
            jokesContainer.append(card);
        }

        setStatus(`Завантаження ${count} жарт(ів) із категорії "${category}" (${sourceLabel})...`);

        const tasks = cards.map((card) => loadJokeIntoCard(card, category, signal));

        Promise.allSettled(tasks).then((results) => {
            if (signal.aborted) {
                return;
            }

            const successCount = results.filter((r) => r.status === "fulfilled").length;
            const errorCount = results.length - successCount;

            if (errorCount === 0) {
                setStatus(
                    `Готово: завантажено ${successCount} з ${count} жартів (категорія "${category}", оновлено о ${formatCurrentTime()}).`
                );
            } else {
                setStatus(
                    `Завершено з помилками: успішно ${successCount}, помилок ${errorCount} (оновлено о ${formatCurrentTime()}).`,
                    true
                );
            }

            subscriber.next({ successCount, errorCount });
            subscriber.complete();
        });

        // Функція очищення: викликається автоматично, якщо switchMap скасовує попередній запит
        return () => {
            controller.abort();
        };
    });
}

// 7. Ініціалізація реактивних потоків RxJS (fromEvent, interval, merge, switchMap)
function initApp() {
    if (typeof rxjs === "undefined") {
        setStatus("Помилка: не вдалося завантажити бібліотеку RxJS. Перевірте підключення до інтернету.", true);
        return;
    }

    const { fromEvent, interval, merge, EMPTY } = rxjs;
    const { map, switchMap, tap } = rxjs.operators;

    const generateClicks$ = fromEvent(generateBtn, "click").pipe(
        map(() => "кнопка «Згенерувати»")
    );

    const categoryChanges$ = fromEvent(categorySelect, "change").pipe(
        map(() => "зміна категорії")
    );

    const autoRefreshTicks$ = fromEvent(autoRefreshToggle, "change").pipe(
        tap((event) => {
            const enabled = event.target.checked;
            autoRefreshStatus.textContent = enabled
                ? "Увімкнено (оновлення кожні 30 с)"
                : "Вимкнено";
        }),
        switchMap((event) => (event.target.checked ? interval(AUTO_REFRESH_MS) : EMPTY)),
        map((tick) => `автооновлення #${tick + 1}`)
    );

    const requestTrigger$ = merge(generateClicks$, categoryChanges$, autoRefreshTicks$);

    requestTrigger$
        .pipe(
            switchMap((sourceLabel) => {
                const count = getValidatedCount();
                if (count === null) {
                    setStatus("Виправте кількість жартів перед генерацією.", true);
                    return EMPTY;
                }

                const category = categorySelect.value;
                return createJokesBatchObservable(count, category, sourceLabel);
            })
        )
        .subscribe();

    // Знімаємо підсвітку помилки під час введення коректного числа
    fromEvent(countInput, "input").subscribe(() => {
        getValidatedCount();
    });
}

initApp();
