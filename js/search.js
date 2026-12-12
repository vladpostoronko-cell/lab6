"use strict";

class NicknamePage {
    constructor() {
        this.form = document.getElementById("search-form");
        this.input = document.getElementById("search-input");
        this.sort = document.getElementById("search-sort");
        this.list = document.getElementById("search-results");
        this.count = document.getElementById("search-count");
        this.status = document.getElementById("search-status");
        this.more = document.getElementById("load-more");
        this.note = document.getElementById("search-restore");

        this.items = [];
        this.total = 0;
        this.query = "";
        this.order = "asc";
        this.restored = new Set();
        this.controller = null;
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
        this.more.addEventListener("click", () => this.load(true));

        if (!this.restore()) this.search();
    }

    restore() {
        const saved = CookieStore.read("nickname");
        if (!saved || !Array.isArray(saved.items) || typeof saved.query !== "string" ||
            !["asc", "desc"].includes(saved.order) || !Number.isInteger(saved.total)) return false;

        this.items = saved.items.filter(item => Number.isInteger(item.id) && typeof item.nickname === "string");
        this.query = saved.query;
        this.order = saved.order;
        this.total = Math.max(saved.total, this.items.length);
        this.input.value = this.query;
        this.sort.value = this.order;
        this.restored = new Set(this.items.map(item => item.id));
        this.list.replaceChildren();
        this.items.forEach(item => this.appendRow(item));
        this.update();
        return true;
    }

    save() {
        CookieStore.save("nickname", {
            query: this.query, order: this.order, total: this.total, items: this.items
        });
    }

    search() {
        this.query = this.input.value.trim();
        this.order = this.sort.value;
        return this.load(false);
    }

    async load(append) {
        // Новый поиск отменяет предыдущий запрос.
        this.controller?.abort();
        const controller = new AbortController();
        this.controller = controller;
        const offset = append ? this.items.length : 0;
        const query = this.query;
        const order = this.order;

        if (!append) {
            this.items = [];
            this.total = 0;
            this.restored.clear();
            this.list.replaceChildren();
            this.note.hidden = true;
            this.count.textContent = "0 из 0";
        }
        this.more.disabled = true;
        this.more.hidden = true;
        setStatus(this.status, "Загрузка данных…");

        try {
            const data = await AjaxClient.post({
                type: "nickname", query, sort: order, offset
            }, controller.signal);
            if (this.controller !== controller) return;
            if (!Array.isArray(data.items) || !Number.isInteger(data.total)) throw new Error("Неверный формат ответа.");
            this.total = data.total;
            // При ленивой загрузке старые DOM-элементы не удаляются.
            const ids = new Set(this.items.map(item => item.id));
            data.items.forEach(item => {
                if (!ids.has(item.id)) {
                    this.items.push(item);
                    ids.add(item.id);
                    this.appendRow(item);
                }
            });
            this.save();
            this.update();
        } catch (error) {
            if (error.name !== "AbortError" && this.controller === controller) {
                setStatus(this.status, error.message, true);
                this.more.hidden = !append || this.items.length >= this.total;
                this.more.disabled = false;
            }
        }
    }

    appendRow(item) {
        const li = element("li");
        const button = element("button", "result-row", item.nickname);
        button.type = "button";
        button.setAttribute("aria-pressed", "false");
        button.classList.toggle("is-restored", this.restored.has(item.id));

        // Можно выбрать любую запись, в том числе из предыдущих загрузок.
        button.addEventListener("click", () => {
            this.list.querySelectorAll(".result-row").forEach(row => {
                row.classList.remove("is-selected");
                row.setAttribute("aria-pressed", "false");
            });
            button.classList.add("is-selected");
            button.setAttribute("aria-pressed", "true");
            this.input.value = item.nickname;
            setStatus(this.status, "Выбран никнейм: " + item.nickname);
        });

        li.append(button);
        this.list.append(li);
    }

    update() {
        this.count.textContent = this.items.length + " из " + this.total;
        this.more.hidden = this.items.length >= this.total;
        this.more.disabled = false;
        this.note.hidden = this.restored.size === 0;
        setStatus(this.status, this.total
            ? "Найдено записей: " + this.total + ". Показано: " + this.items.length + "."
            : "Ничего не найдено.");
    }
}

new NicknamePage();
