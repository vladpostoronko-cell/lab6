<?php
// ЛР №6: один AJAX-обработчик для поиска никнеймов и новостей.
// Данные берутся из JSON-файлов; POST выполняется без перезагрузки страницы.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function respond($data, $status = 200)
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function readData($file)
{
    $data = json_decode(file_get_contents(__DIR__ . '/data/' . $file), true);
    if (!is_array($data)) {
        respond(['error' => 'Не удалось прочитать данные.'], 500);
    }
    return $data;
}

function lowerText($value)
{
    // Работает даже без расширения mbstring.
    if (function_exists('mb_strtolower')) {
        return mb_strtolower($value, 'UTF-8');
    }
    $upper = preg_split('//u', 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', -1, PREG_SPLIT_NO_EMPTY);
    $lower = preg_split('//u', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', -1, PREG_SPLIT_NO_EMPTY);
    return strtolower(strtr($value, array_combine($upper, $lower)));
}

function hasAllWords($text, $query)
{
    $text = lowerText($text);
    $words = preg_split('/\s+/u', trim(lowerText($query)), -1, PREG_SPLIT_NO_EMPTY);
    // Поиск по нескольким словам: должны встретиться все введённые слова.
    foreach ($words ?: [] as $word) {
        if (strpos($text, $word) === false) {
            return false;
        }
    }
    return true;
}

function param($name, $default = '')
{
    $value = $_POST[$name] ?? $_GET[$name] ?? $default;
    return is_scalar($value) ? (string)$value : (string)$default;
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET' && $method !== 'POST') {
    respond(['error' => 'Используйте POST для AJAX-запросов.'], 405);
}

// GET без параметров позволяет проверить JSON непосредственно в браузере.
$type = param('type', $method === 'GET' ? 'nickname' : '');
if ($type !== 'nickname' && $type !== 'news') {
    respond(['error' => 'Неверный type. Допустимые значения: nickname и news.'], 400);
}

$data = readData($type === 'nickname' ? 'nicknames.json' : 'news.json');

// Расширенный текст одной новости запрашивается только при её открытии.
if ($type === 'news' && param('id') !== '') {
    $id = (int)param('id');
    foreach ($data as $item) {
        if ($item['id'] === $id) {
            respond($item);
        }
    }
    respond(['error' => 'Новость не найдена.'], 404);
}

// Прямое открытие ajax.php?type=news также показывает исходный набор JSON.
if ($method === 'GET' && !isset($_GET['query']) && !isset($_GET['limit']) && !isset($_GET['offset']) && !isset($_GET['sort'])) {
    respond($data);
}

$query = trim(param('query'));
$sort = param('sort', $type === 'nickname' ? 'asc' : 'newest');
$filtered = array_values(array_filter($data, function ($item) use ($type, $query) {
    $text = $type === 'nickname' ? $item['nickname'] : $item['title'] . ' ' . $item['summary'] . ' ' . $item['text'];
    return hasAllWords($text, $query);
}));

usort($filtered, function ($a, $b) use ($type, $sort) {
    if ($type === 'nickname') {
        $cmp = strcmp(lowerText($a['nickname']), lowerText($b['nickname']));
        if ($sort === 'desc') $cmp = -$cmp;
    } elseif ($sort === 'asc' || $sort === 'desc') {
        $cmp = strcmp(lowerText($a['title']), lowerText($b['title']));
        if ($sort === 'desc') $cmp = -$cmp;
    } else {
        // Даты в формате YYYY-MM-DD можно сравнивать как строки.
        $cmp = strcmp($a['date'], $b['date']);
        if ($sort !== 'oldest') $cmp = -$cmp;
    }
    return $cmp ?: ($a['id'] <=> $b['id']);
});

// Количество записей фиксировано требованиями задания: 10 / 5.
$limit = $type === 'nickname' ? 10 : 5;
$offset = max(0, (int)param('offset', '0'));
$total = count($filtered);
$items = array_slice($filtered, $offset, $limit);
if ($type === 'news') {
    // В списке только аннотация — полный текст загружается отдельным запросом.
    $items = array_map(function ($item) {
        return [
            'id' => $item['id'],
            'title' => $item['title'],
            'date' => $item['date'],
            'summary' => $item['summary']
        ];
    }, $items);
}

respond([
    'items' => $items,
    'total' => $total,
    'offset' => $offset,
    'limit' => $limit
]);
