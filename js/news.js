"use strict";

class NewsPage {
    constructor() {
        this.form = document.getElementById("news-form");
        this.input = document.getElementById("news-query");
        this.sort = document.getElementById("news-sort");
        this.list = document.getElementById("news-list");
        this.status = document.getElementById("news-status");
        this.nav = document.getElementById("pagination");
        this.note = document.getElementById("news-restore");

        this.modal = document.getElementById("news-modal");
        this.modalTitle = document.getElementById("modal-title");
        this.modalDate = document.getElementById("modal-date");
        this.modalText = document.getElementById("modal-text");

        this.items = [];
        this.query = "";
        this.order = "newest";
        this.page = 1;
        this.total = 0;
        this.limit = 5;
        this.restored = new Set();
        this.controller = null;
        this.detailController = null;
        this.debounce = null;

        this.form.addEventListener("submit", event => {
            event.preventDefault();
            clearTimeout(this.debounce);
            this.search();
        });
        this.input.addEventListener("input", () => {
            clearTimeout(this.debounce);
            this.debounce = setTimeout(() => this.search(), 350);
        });
        this.sort.addEventListener("change", () => {
            clearTimeout(this.debounce);
            this.search();
        });
        document.getElementById("modal-close").addEventListener("click", () => this.modal.close());
        this.modal.addEventListener("close", () => this.detailController?.abort());

        // Если cookies существуют, сразу показать сохранённые данные,
        // затем запросить актуальную страницу новостей.
        this.restore();
        this.load(this.page, true);
    }

    restore() {
        const saved = CookieStore.read("news");
        if (!saved || !Array.isArray(saved.items) || typeof saved.query !== "string" ||
            !["newest", "oldest", "asc", "desc"].includes(saved.order) ||
            !Number.isInteger(saved.total) || !Number.isInteger(saved.page)) return;
        this.items = saved.items.filter(item => Number.isInteger(item.id) &&
            typeof item.title === "string" && typeof item.summary === "string" && typeof item.date === "string");
        this.total = Math.max(0, saved.total);
        this.page = Math.max(1, Math.min(saved.page, Math.ceil(this.total / this.limit) || 1));
        this.query = saved.query;
        this.order = saved.order;
        this.input.value = this.query;
        this.sort.value = this.order;
        this.restored = new Set(this.items.map(item => item.id));
        this.render();
    }

    save() {
        CookieStore.save("news", {
            query: this.query, order: this.order, page: this.page,
            total: this.total, items: this.items
        });
    }

    search() {
        this.query = this.input.value.trim();
        this.order = this.sort.value;
        return this.load(1);
    }

    async load(page, keepRestored = false) {
        this.controller?.abort();
        const controller = new AbortController();
        this.controller = controller;
        if (!keepRestored) {
            this.restored.clear();
            this.note.hidden = true;
        }
        this.nav.querySelectorAll("button").forEach(button => button.disabled = true);
        setStatus(this.status, "Загрузка новостей…");

        try {
            const data = await AjaxClient.post({
                type: "news", query: this.query, sort: this.order,
                offset: (page - 1) * this.limit
            }, controller.signal);
            if (this.controller !== controller) return;
            if (!Array.isArray(data.items) || !Number.isInteger(data.total)) throw new Error("Неверный формат ответа.");
            this.total = data.total;
            const lastPage = Math.max(1, Math.ceil(this.total / this.limit));
            if (page > lastPage) {
                return this.load(lastPage, keepRestored);
            }

            // Маркируем только совпадающие с восстановленными данными записи.
            if (keepRestored) {
                const cached = new Map(this.items.map(item => [item.id, JSON.stringify(item)]));
                this.restored = new Set(data.items.filter(item =>
                    this.restored.has(item.id) && cached.get(item.id) === JSON.stringify(item)
                ).map(item => item.id));
            }

            this.page = page;
            this.items = data.items;
            this.render();
            this.save();
        } catch (error) {
            if (error.name !== "AbortError" && this.controller === controller) {
                this.renderPagination();
                setStatus(this.status, error.message, true);
            }
        }
    }

    render() {
        // Заменяем только блок новостей, не всю HTML-страницу.
        this.list.replaceChildren();
        this.items.forEach(item => {
            const card = element("article", "news-card");
            card.classList.toggle("is-restored", this.restored.has(item.id));
            const title = element("h3", "", item.title);
            const body = element("div", "news-body");
            const date = element("p", "news-date", formatDate(item.date));
            const summary = element("p", "news-summary", item.summary);
            const actions = element("div", "news-actions");
            const button = element("button", "more-info", "Прочитать больше");
            button.type = "button";
            button.addEventListener("click", () => this.openNews(item));
            actions.append(button);
            body.append(date, summary, actions);
            card.append(title, body);
            this.list.append(card);
        });
        this.note.hidden = this.restored.size === 0;
        setStatus(this.status, this.total
            ? "Найдено: " + this.total + ". Страница " + this.page + " из " + Math.ceil(this.total / this.limit) + "."
            : "Новости по этому запросу не найдены.");
        this.renderPagination();
    }

    renderPagination() {
        this.nav.replaceChildren();
        const pages = Math.ceil(this.total / this.limit);
        if (!pages) return;

        const addButton = (label, page, disabled = false, current = false) => {
            const button = element("button", "", label);
            button.type = "button";
            button.disabled = disabled || current;
            if (current) button.setAttribute("aria-current", "page");
            button.addEventListener("click", () => this.load(page));
            this.nav.append(button);
        };

        addButton("Назад", this.page - 1, this.page === 1);
        for (let page = 1; page <= pages; page++) {
            addButton(String(page), page, false, page === this.page);
        }
        addButton("Вперёд", this.page + 1, this.page === pages);
    }

    async openNews(item) {
        this.detailController?.abort();
        const controller = new AbortController();
        this.detailController = controller;
        this.modalTitle.textContent = item.title;
        this.modalDate.textContent = formatDate(item.date);
        this.modalText.textContent = "Загрузка полного текста…";
        if (!this.modal.open) this.modal.showModal();

        try {
            // Отдельный POST-запрос выполняется именно при открытии окна.
            const data = await AjaxClient.post({ type: "news", id: item.id }, controller.signal);
            if (controller !== this.detailController || !this.modal.open) return;
            if (typeof data.text !== "string") throw new Error("Неверный ответ сервера.");
            this.modalTitle.textContent = data.title;
            this.modalDate.textContent = formatDate(data.date);
            this.modalText.textContent = data.text;
        } catch (error) {
            if (error.name !== "AbortError" && controller === this.detailController && this.modal.open) {
                this.modalText.textContent = error.message;
            }
        }
    }
}

new NewsPage();
