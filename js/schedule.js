"use strict";

const DAY_NAMES = [
    "Понедельник", "Вторник", "Среда", "Четверг",
    "Пятница", "Суббота", "Воскресенье"
];

function dayNumber(date) {
    return date.getDay() || 7;
}

// Номер учебной недели считается от понедельника недели 1 сентября.
// Расчёт по UTC-календарным дням не зависит от перехода на летнее время.
function academicWeek(date, weekOne = "upper") {
    const year = date.getMonth() < 8 ? date.getFullYear() - 1 : date.getFullYear();
    const september = new Date(year, 8, 1);
    const mondayDay = 1 - (dayNumber(september) - 1);
    const start = Date.UTC(year, 8, mondayDay);
    const current = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const number = Math.floor((current - start) / (7 * 86400000)) + 1;
    const upper = number % 2 === 1 ? weekOne === "upper" : weekOne !== "upper";
    return { number, value: upper ? "upper" : "lower" };
}

function dateForDay(today, day) {
    const result = new Date(today);
    result.setDate(result.getDate() + day - dayNumber(today));
    return result;
}

class SchedulePage {
    constructor() {
        this.today = new Date();
        this.form = document.getElementById("schedule-form");
        this.fields = {
            query: document.getElementById("subject-query"),
            course: document.getElementById("course-select"),
            group: document.getElementById("group-select"),
            day: document.getElementById("day-select")
        };
        this.list = document.getElementById("schedule-list");
        this.heading = document.getElementById("schedule-heading");
        this.origin = document.getElementById("schedule-origin");
        this.status = document.getElementById("schedule-status");
        this.note = document.getElementById("schedule-restore");
        this.fields.day.value = String(dayNumber(this.today));
        document.getElementById("today-date").textContent = formatDate(this.today);
        this.ready = false;
        this.lessons = [];
        this.bells = new Map();

        this.form.addEventListener("submit", event => {
            event.preventDefault();
            if (this.ready) this.applyFilters(true);
        });

        Object.entries(this.fields).forEach(([name, field]) => {
            field.addEventListener(name === "query" ? "input" : "change", () => {
                if (!this.ready) return;
                field.classList.remove("filter-restored");
                if (name === "course") {
                    this.fillGroups(this.fields.group.value);
                }
                this.applyFilters(true);
            });
        });
        this.initialize();
    }

    async initialize() {
        try {
            // Расписание и звонки загружаются независимо из двух JSON-файлов.
            const [schedule, bells] = await Promise.all([
                AjaxClient.json("data/schedule.json"),
                AjaxClient.json("data/bells.json")
            ]);
            if (!Array.isArray(schedule.lessons) || !Array.isArray(bells)) {
                throw new Error("Неверная структура JSON расписания.");
            }
            this.lessons = schedule.lessons;
            this.bells = new Map(bells.map(item => [item.pair, item]));
            this.origin.textContent = schedule.source || "";
            this.week = academicWeek(this.today, schedule.weekOne);
            const weekElement = document.getElementById("study-week");
            const tooltip = document.getElementById("week-number");
            const weekName = this.week.value === "upper" ? "Верхняя неделя" : "Нижняя неделя";
            weekElement.replaceChildren(document.createTextNode(weekName), tooltip);
            tooltip.textContent = "Учебная неделя №" + this.week.number;
            weekElement.setAttribute("title", tooltip.textContent);
            weekElement.setAttribute("aria-label", weekName + ". " + tooltip.textContent);

            const courses = [...new Set(this.lessons.map(lesson => lesson.course))].sort((a, b) => a - b);
            courses.forEach(course => this.addOption(this.fields.course, String(course), course + " курс"));

            const saved = CookieStore.read("filters");
            const restored = saved && typeof saved === "object";
            if (restored && typeof saved.query === "string") {
                this.fields.query.value = saved.query;
                this.fields.query.classList.add("filter-restored");
            }
            const availableCourses = [...this.fields.course.options].map(option => option.value);
            const wantedCourse = restored && availableCourses.includes(saved.course)
                ? saved.course : String(schedule.defaultCourse ?? "");
            if ([...this.fields.course.options].some(option => option.value === wantedCourse)) {
                this.fields.course.value = wantedCourse;
                if (restored && saved.course === wantedCourse) this.fields.course.classList.add("filter-restored");
            }
            const availableGroups = this.lessons.filter(lesson =>
                !wantedCourse || String(lesson.course) === wantedCourse
            ).map(lesson => lesson.group);
            const wantedGroup = restored && (saved.group === "" || availableGroups.includes(saved.group))
                ? saved.group : (schedule.defaultGroup ?? "");
            this.fillGroups(wantedGroup);
            if (restored && saved.group === this.fields.group.value) this.fields.group.classList.add("filter-restored");
            if (restored && /^[1-7]$/.test(saved.day)) {
                this.fields.day.value = String(saved.day);
                this.fields.day.classList.add("filter-restored");
            }

            this.ready = true;
            // При первом входе по умолчанию выбран сегодняшний день.
            this.applyFilters(false);
        } catch (error) {
            setStatus(this.status, error.message, true);
        }
    }

    addOption(select, value, text) {
        const option = element("option", "", text);
        option.value = value;
        select.append(option);
    }

    fillGroups(wanted) {
        const course = this.fields.course.value;
        const groups = [...new Set(this.lessons.filter(lesson =>
            !course || String(lesson.course) === course
        ).map(lesson => lesson.group))].sort((a, b) => a.localeCompare(b, "ru"));
        const select = this.fields.group;
        select.replaceChildren();
        this.addOption(select, "", "Все группы");
        groups.forEach(group => this.addOption(select, group, group));
        if (groups.includes(wanted) || wanted === "") {
            select.value = wanted;
        } else {
            select.value = "";
            select.classList.remove("filter-restored");
        }
    }

    filters() {
        return {
            query: this.fields.query.value.trim(),
            course: this.fields.course.value,
            group: this.fields.group.value,
            day: this.fields.day.value
        };
    }

    applyFilters(save) {
        const filters = this.filters();
        if (save) CookieStore.save("filters", filters);

        const selectedDay = Number(filters.day);
        const date = dateForDay(this.today, selectedDay);
        const filtered = this.lessons.filter(lesson =>
            lesson.day === selectedDay &&
            (lesson.week === "both" || lesson.week === this.week.value) &&
            (!filters.course || String(lesson.course) === filters.course) &&
            (!filters.group || lesson.group === filters.group) &&
            hasAllWords(lesson.subject, filters.query)
        ).sort((a, b) => a.pair - b.pair || a.course - b.course || a.group.localeCompare(b.group, "ru"));

        this.heading.textContent = DAY_NAMES[selectedDay - 1] + ", " + formatDate(date);
        this.list.replaceChildren();
        filtered.forEach(lesson => this.renderLesson(lesson, date));
        this.note.hidden = !Object.values(this.fields).some(field => field.classList.contains("filter-restored"));
        setStatus(this.status, filtered.length ? "Найдено занятий: " + filtered.length + "." : "На этот день по выбранным фильтрам занятий нет.");
    }

    renderLesson(lesson, date) {
        const details = element("details", "lesson");
        const summary = element("summary");
        const bell = this.bells.get(lesson.pair);
        const time = bell ? bell.start + " — " + bell.end : "Время не указано";

        const day = element("span", "lesson-day", DAY_NAMES[lesson.day - 1]);
        day.append(element("span", "", formatDate(date)));

        const pair = element("span", "lesson-pair", lesson.pair + " пара");
        pair.append(element("span", "", time));

        const subject = element("span", "lesson-subject", lesson.subject);
        const subtitle = lesson.type === "Не указан" ? "Тип занятия не указан" : lesson.type;
        subject.append(element("small", "", subtitle + (lesson.note === "Перенос." ? " · перенос" : "")));
        const modeLabels = { "Дистант": "Дистант", "Очно": "Очно", "Дистант или очно": "Дистант / очно" };
        const room = element("span", "lesson-room", modeLabels[lesson.format] || (lesson.room ? "ауд. " + lesson.room : "—"));

        summary.append(day, pair, subject, room);

        const info = element("dl", "lesson-details");
        [
            ["Предмет", lesson.subject],
            ["Тип занятия", lesson.type],
            ["Формат занятия", lesson.format || "Не указан"],
            ["Преподаватель", lesson.teacher || "Не указан"],
            ["Аудитория", lesson.room || (lesson.format === "Дистант" ? "Не требуется" : "Не указана")],
            ["Курс / группа", lesson.course + " курс, " + lesson.group],
            ["Время", lesson.pair + " пара (" + time + ")"],
            ["Неделя", lesson.week === "both" ? "Каждую неделю" : (lesson.week === "upper" ? "Верхняя" : "Нижняя")],
            ["Дата", formatDate(date)],
            ...(lesson.note ? [["Примечание", lesson.note]] : [])
        ].forEach(([label, value]) => {
            const block = element("div");
            block.append(element("dt", "", label), element("dd", "", value));
            info.append(block);
        });

        // Accordion: раскрывается один блок, остальные занятия смещаются ниже.
        details.addEventListener("toggle", () => {
            if (details.open) {
                this.list.querySelectorAll("details[open]").forEach(other => {
                    if (other !== details) other.open = false;
                });
            }
        });

        details.append(summary, info);
        this.list.append(details);
    }
}

new SchedulePage();
