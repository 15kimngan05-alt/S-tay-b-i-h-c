/**
 * Google Apps Script Backend chuẩn cho ứng dụng "Sổ Tay Ôn Bài" (Lớp 44 học sinh)
 * - Hỗ trợ GET: action=getAll, action=getByDate&date=...&subject=...
 * - Hỗ trợ POST: action=saveStudents, saveTask, deleteTask, submitWork, saveClassLog, deleteClassLog
 * - Lưu trữ bền vững lên Google Sheets (DanhSach44HS, NhiemVu, BaiNop, NhatKyLop, Settings)
 * - Lưu tệp đa phương tiện (hình ảnh, âm thanh, video) lên Google Drive phân thư mục theo Ngày / Môn
 * - Khử trùng lặp theo submissionId (upsert) & ép định dạng chuỗi cho cột ngày để tránh lệch múi giờ.
 */

var DRIVE_ROOT_FOLDER_NAME = 'SoTayOnBai_Lop44';
var SHEET_STUDENTS = 'DanhSach44HS';
var SHEET_TASKS = 'NhiemVu';
var SHEET_SUBMISSIONS = 'BaiNop';
var SHEET_CLASS_LOGS = 'NhatKyLop';
var SHEET_SETTINGS = 'Settings';

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || 'getAll');

    if (action === 'getByDate') {
      var date = normalizeDateStr_(params.date || '');
      var subject = normalizeSubjectKey_(params.subject || '');
      var allTasks = readTasks_();
      var allSubs = readSubmissions_();
      var allLogs = readClassLogs_();
      var deletedIds = readDeletedTaskIds_();

      var filteredTasks = allTasks.filter(function (t) {
        if (date && t.date !== date) return false;
        if (subject && normalizeSubjectKey_(t.subject) !== subject) return false;
        return true;
      });
      var filteredSubs = allSubs.filter(function (s) {
        if (date && s.date !== date) return false;
        if (subject && normalizeSubjectKey_(s.subject) !== subject) return false;
        return true;
      });
      var filteredLogs = allLogs.filter(function (l) {
        if (date && l.date !== date) return false;
        if (subject && normalizeSubjectKey_(l.subject) !== subject) return false;
        return true;
      });

      return jsonResponse_({
        ok: true,
        tasks: filteredTasks,
        deletedTaskIds: deletedIds,
        submissions: filteredSubs,
        classLogs: filteredLogs,
      });
    }

    if (action === 'getClassLogs') {
      return jsonResponse_({
        ok: true,
        classLogs: readClassLogs_(),
      });
    }

    // Default: action=getAll
    return jsonResponse_({
      ok: true,
      className: readSetting_('className') || 'Lớp chủ nhiệm · Sĩ số 44',
      studentsUpdatedAt: readSetting_('studentsUpdatedAt') || '',
      students: readStudents_(),
      tasks: readTasks_(),
      deletedTaskIds: readDeletedTaskIds_(),
      submissions: readSubmissions_(),
      classLogs: readClassLogs_(),
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(rawBody);
    var action = String(body.action || '');

    if (action === 'saveStudents') {
      var savedInfo = saveStudents_(body.students || [], body.className || '', body.updatedAt || '');
      return jsonResponse_({
        ok: true,
        count: savedInfo.count,
        className: savedInfo.className,
        studentsUpdatedAt: savedInfo.studentsUpdatedAt,
      });
    }

    if (action === 'saveTask') {
      var savedTask = saveTask_(body);
      return jsonResponse_({ ok: true, taskId: savedTask.taskId });
    }

    if (action === 'deleteTask') {
      var rawTaskId = String(body.taskId || body.id || '').trim();
      var deletedCount = deleteTask_(rawTaskId, body.date, body.subject);
      return jsonResponse_({
        ok: true,
        deletedTaskId: rawTaskId,
        deletedCount: deletedCount,
      });
    }

    if (action === 'submitWork') {
      var saved = saveSubmission_(body);
      return jsonResponse_({
        ok: true,
        submissionId: saved.submissionId,
        mediaUrl: saved.mediaUrl || '',
        mindmapJson: saved.mindmapJson || '[]',
      });
    }

    if (action === 'saveClassLog') {
      var savedLog = saveClassLog_(body);
      return jsonResponse_({ ok: true, logId: savedLog.logId });
    }

    if (action === 'deleteClassLog') {
      deleteClassLog_(body.logId, body.date, body.subject);
      return jsonResponse_({ ok: true, deletedLogId: body.logId || '' });
    }

    return jsonResponse_({ ok: false, error: 'Action không hợp lệ: ' + action });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      error: err && err.message ? err.message : String(err),
    });
  } finally {
    lock.releaseLock();
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet_(name, headers) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  } else {
    var existingHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
      return String(h).trim();
    });
    headers.forEach(function (h) {
      if (existingHeaders.indexOf(h) === -1) {
        sheet.getRange(1, sheet.getLastColumn() + 1).setValue(h);
        existingHeaders.push(h);
      }
    });
  }
  return sheet;
}

function pad2_(n) {
  return ('0' + Number(n)).slice(-2);
}

function normalizeSubjectKey_(val) {
  var s = String(val || '').trim().toLowerCase();
  if (!s) return '';
  return s
    .replace(/vật\s*lý/g, 'vật lí')
    .replace(/địa\s*lý/g, 'địa lí')
    .replace(/\s+/g, ' ');
}

function normalizeDateStr_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]') {
    if (isNaN(val.getTime())) return '';
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  if (!s) return '';

  // Leading apostrophe from Sheets text prefix
  if (s.charAt(0) === "'") {
    s = s.slice(1).trim();
  }

  // YYYY-MM-DD or YYYY/MM/DD (without T timezone offset)
  var ymdMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:\s.*)?$/);
  if (ymdMatch && s.indexOf('T') === -1) {
    return ymdMatch[1] + '-' + pad2_(ymdMatch[2]) + '-' + pad2_(ymdMatch[3]);
  }

  // Vietnamese DD/MM/YYYY or DD-MM-YYYY
  var dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s.*)?$/);
  if (dmyMatch) {
    var first = Number(dmyMatch[1]);
    var second = Number(dmyMatch[2]);
    var year = dmyMatch[3];
    // Treat as DD/MM/YYYY unless month > 12 (swap fallback)
    var day = second > 12 ? second : first;
    var month = second > 12 ? first : second;
    return year + '-' + pad2_(month) + '-' + pad2_(day);
  }

  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return s.slice(0, 10);
}

function readSetting_(key) {
  var sheet = getOrCreateSheet_(SHEET_SETTINGS, ['key', 'value']);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(key)) {
      return rows[i][1] ? String(rows[i][1]) : '';
    }
  }
  return '';
}

function writeSetting_(key, value) {
  var sheet = getOrCreateSheet_(SHEET_SETTINGS, ['key', 'value']);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === String(key)) {
      sheet.getRange(i + 1, 2).setValue(String(value));
      return;
    }
  }
  sheet.appendRow([String(key), String(value)]);
}

function readDeletedTaskIds_() {
  var raw = readSetting_('deletedTaskIds');
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(function (id) { return String(id || '').trim(); }).filter(Boolean);
  } catch (e) {
    return [];
  }
}

function addDeletedTaskId_(taskId) {
  var clean = String(taskId || '').trim();
  if (!clean) return;
  var existing = readDeletedTaskIds_();
  if (existing.indexOf(clean) === -1) {
    existing.push(clean);
  }
  if (existing.length > 500) {
    existing = existing.slice(existing.length - 500);
  }
  writeSetting_('deletedTaskIds', JSON.stringify(existing));
}

function removeDeletedTaskId_(taskId) {
  var clean = String(taskId || '').trim();
  if (!clean) return;
  var existing = readDeletedTaskIds_();
  var filtered = existing.filter(function (id) { return id !== clean; });
  if (filtered.length !== existing.length) {
    writeSetting_('deletedTaskIds', JSON.stringify(filtered));
  }
}

function getStudentHeaders_() {
  return ['stt', 'studentCode', 'studentName', 'groupName', 'note', 'id'];
}

function saveStudents_(students, className, updatedAt) {
  var finalClassName = className ? String(className).trim() : (readSetting_('className') || 'Lớp chủ nhiệm · Sĩ số 44');
  var finalUpdatedAt = updatedAt ? String(updatedAt) : new Date().toISOString();

  if (finalClassName) {
    writeSetting_('className', finalClassName);
  }
  writeSetting_('studentsUpdatedAt', finalUpdatedAt);

  var headers = getStudentHeaders_();
  var sheet = getOrCreateSheet_(SHEET_STUDENTS, headers);
  var colHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
    return String(h).trim();
  });

  var list = Array.isArray(students) ? students : [];
  var rowsToWrite = [];

  for (var idx = 0; idx < list.length && idx < 200; idx++) {
    var st = list[idx] || {};
    var stt = Number(st.stt) || (idx + 1);
    var defaultCode = 'HS' + ('0' + stt).slice(-2);
    var studentCode = String(st.studentCode || st.code || st.maHS || st.id || defaultCode).trim();
    var studentName = String(st.studentName || st.name || st.hoTen || ('Học sinh ' + stt)).trim();
    var groupName = String(st.groupName || st.group || st.to || '').trim();
    var note = String(st.note || st.ghiChu || '').trim();
    var id = String(st.id || studentCode || defaultCode).trim();

    if (!studentName) continue;

    var recordMap = {
      stt: stt,
      studentCode: studentCode,
      studentName: studentName,
      name: studentName,
      groupName: groupName,
      note: note,
      id: id,
    };

    rowsToWrite.push(colHeaders.map(function (h) {
      return recordMap.hasOwnProperty(h) ? recordMap[h] : '';
    }));
  }

  var existingLastRow = sheet.getLastRow();
  if (existingLastRow > 1) {
    sheet.getRange(2, 1, existingLastRow - 1, sheet.getLastColumn()).clearContent();
  }
  if (rowsToWrite.length > 0) {
    sheet.getRange(2, 1, rowsToWrite.length, colHeaders.length).setValues(rowsToWrite);
  }
  // Remove excess blank rows at the bottom if replaced list is shorter
  if (existingLastRow > rowsToWrite.length + 1) {
    sheet.deleteRows(rowsToWrite.length + 2, existingLastRow - (rowsToWrite.length + 1));
  }

  return {
    count: rowsToWrite.length,
    className: finalClassName,
    studentsUpdatedAt: finalUpdatedAt,
  };
}

function readStudentsFromSheet_(sheet) {
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var out = [];

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var obj = {};
    for (var c = 0; c < colHeaders.length; c++) {
      obj[colHeaders[c]] = row[c];
    }
    var stt = Number(obj.stt || obj.STT) || (out.length + 1);
    var defaultCode = 'HS' + ('0' + stt).slice(-2);
    var studentCode = String(obj.studentCode || obj.code || obj.maHS || obj.id || defaultCode).trim();
    var studentName = String(obj.studentName || obj.name || obj.hoTen || '').trim();
    var groupName = String(obj.groupName || obj.group || obj.to || '').trim();
    var note = String(obj.note || obj.ghiChu || '').trim();
    var id = String(obj.id || studentCode || defaultCode).trim();

    if (!studentName && !studentCode) continue;

    out.push({
      id: id,
      stt: stt,
      studentCode: studentCode,
      studentName: studentName || ('Học sinh ' + stt),
      name: studentName || ('Học sinh ' + stt),
      groupName: groupName,
      note: note,
    });
  }
  return out;
}

function readStudents_() {
  var mainSheet = getOrCreateSheet_(SHEET_STUDENTS, getStudentHeaders_());
  var mainStudents = readStudentsFromSheet_(mainSheet);
  if (mainStudents.length > 0) {
    return mainStudents;
  }

  // Fallback to legacy "Students" sheet only if DanhSach44HS is currently empty
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var legacySheet = ss.getSheetByName('Students');
  if (legacySheet && legacySheet.getLastRow() > 1) {
    return readStudentsFromSheet_(legacySheet);
  }
  return [];
}

function getTaskHeaders_() {
  return ['taskId', 'date', 'subject', 'lessonTitle', 'focusContent', 'deadline', 'suggestedMindmap', 'updatedAt'];
}

function saveTask_(task) {
  var headers = getTaskHeaders_();
  var sheet = getOrCreateSheet_(SHEET_TASKS, headers);
  var colHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
    return String(h).trim();
  });

  var taskId = String(task.taskId || task.id || ('task_' + Date.now())).trim();
  var dateNormalized = normalizeDateStr_(task.date);

  // If this taskId was previously marked deleted, unmark it because it is being explicitly saved now
  removeDeletedTaskId_(taskId);

  var recordMap = {
    taskId: taskId,
    id: taskId,
    date: "'" + dateNormalized,
    subject: String(task.subject || '').trim(),
    lessonTitle: String(task.lessonTitle || '').trim(),
    focusContent: String(task.focusContent || '').trim(),
    deadline: String(task.deadline || '').trim(),
    suggestedMindmap: JSON.stringify(task.suggestedMindmap || []),
    updatedAt: String(task.updatedAt || new Date().toISOString()),
  };

  var rowValues = colHeaders.map(function (h) {
    return recordMap.hasOwnProperty(h) ? recordMap[h] : '';
  });

  var rows = sheet.getDataRange().getValues();
  var idColIdx = colHeaders.indexOf('taskId');
  if (idColIdx === -1) idColIdx = colHeaders.indexOf('id');

  for (var i = 1; i < rows.length; i++) {
    var existingId = idColIdx >= 0 ? String(rows[i][idColIdx] || '').trim() : '';
    if (existingId && existingId === taskId) {
      sheet.getRange(i + 1, 1, 1, colHeaders.length).setValues([rowValues]);
      return { taskId: taskId };
    }
  }
  sheet.appendRow(rowValues);
  return { taskId: taskId };
}

function deleteTaskOnSheet_(sheet, targetId, date, subject) {
  if (!sheet || sheet.getLastRow() <= 1) return 0;
  var data = sheet.getDataRange().getValues();
  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var taskIdCol = colHeaders.indexOf('taskId');
  var idCol = colHeaders.indexOf('id');
  var dateCol = colHeaders.indexOf('date');
  var subjectCol = colHeaders.indexOf('subject');

  var normTargetId = String(targetId || '').trim().toLowerCase();
  var normTargetDate = normalizeDateStr_(date);
  var normTargetSubj = String(subject || '').trim().toLowerCase();
  var deletedCount = 0;

  for (var i = data.length - 1; i >= 1; i--) {
    var rowTaskId = taskIdCol >= 0 ? String(data[i][taskIdCol] || '').trim() : '';
    var rowId = idCol >= 0 ? String(data[i][idCol] || '').trim() : '';
    var effectiveRowId = (rowTaskId || rowId).toLowerCase();
    var rowDate = dateCol >= 0 ? normalizeDateStr_(data[i][dateCol]) : '';
    var rowSubj = subjectCol >= 0 ? String(data[i][subjectCol] || '').trim().toLowerCase() : '';
    var fallbackCompositeId = (rowDate && rowSubj) ? ('task_' + rowDate + '_' + rowSubj) : '';

    var matchById = Boolean(
      normTargetId && (effectiveRowId === normTargetId || (fallbackCompositeId && fallbackCompositeId === normTargetId))
    );
    var matchByComposite = Boolean(
      !effectiveRowId &&
      normTargetDate &&
      normTargetSubj &&
      rowDate === normTargetDate &&
      rowSubj === normTargetSubj
    );

    if (matchById || matchByComposite) {
      sheet.deleteRow(i + 1);
      deletedCount++;
    }
  }
  return deletedCount;
}

function deleteTask_(taskId, date, subject) {
  var cleanId = String(taskId || '').trim();
  if (cleanId) {
    addDeletedTaskId_(cleanId);
  }

  var mainSheet = getOrCreateSheet_(SHEET_TASKS, getTaskHeaders_());
  var totalDeleted = deleteTaskOnSheet_(mainSheet, cleanId, date, subject);

  // Also delete from legacy "Tasks" sheet if it exists so old rows never resurrect
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var legacySheet = ss.getSheetByName('Tasks');
  if (legacySheet) {
    totalDeleted += deleteTaskOnSheet_(legacySheet, cleanId, date, subject);
  }
  return totalDeleted;
}

function readTasksFromSheet_(sheet, deletedSet) {
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];
  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var out = [];

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var obj = {};
    for (var c = 0; c < colHeaders.length; c++) {
      obj[colHeaders[c]] = row[c];
    }
    var dateVal = normalizeDateStr_(obj.date);
    var subjectVal = String(obj.subject || '').trim();
    if (!dateVal || !subjectVal) continue;
    var rawTaskId = String(obj.taskId || obj.id || ('task_' + dateVal + '_' + subjectVal)).trim();
    if (!rawTaskId || deletedSet[rawTaskId.toLowerCase()]) continue;

    out.push({
      taskId: rawTaskId,
      date: dateVal,
      subject: subjectVal,
      lessonTitle: String(obj.lessonTitle || obj.title || ''),
      focusContent: String(obj.focusContent || obj.description || ''),
      deadline: String(obj.deadline || ''),
      suggestedMindmap: obj.suggestedMindmap ? String(obj.suggestedMindmap) : '[]',
      updatedAt: String(obj.updatedAt || ''),
    });
  }
  return out;
}

function readTasks_() {
  var deletedIds = readDeletedTaskIds_();
  var deletedSet = {};
  deletedIds.forEach(function (id) {
    deletedSet[String(id).trim().toLowerCase()] = true;
  });

  var mainSheet = getOrCreateSheet_(SHEET_TASKS, getTaskHeaders_());
  var mainTasks = readTasksFromSheet_(mainSheet, deletedSet);

  // Merge any non-deleted tasks from legacy "Tasks" sheet if present
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var legacySheet = ss.getSheetByName('Tasks');
  if (!legacySheet || legacySheet.getLastRow() <= 1) {
    return mainTasks;
  }

  var byId = {};
  mainTasks.forEach(function (t) { byId[t.taskId.toLowerCase()] = true; });
  readTasksFromSheet_(legacySheet, deletedSet).forEach(function (t) {
    if (!byId[t.taskId.toLowerCase()]) {
      byId[t.taskId.toLowerCase()] = true;
      mainTasks.push(t);
    }
  });
  return mainTasks;
}

function getOrCreateSubFolder_(parent, name) {
  var it = parent.getFoldersByName(name);
  if (it.hasNext()) return it.next();
  return parent.createFolder(name);
}

function saveMediaToDrive_(dateStr, subject, studentId, fileName, mimeType, fileBase64) {
  var rootIt = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER_NAME);
  var root = rootIt.hasNext() ? rootIt.next() : DriveApp.createFolder(DRIVE_ROOT_FOLDER_NAME);
  var dateFolder = getOrCreateSubFolder_(root, dateStr || 'Khac');
  var subjectFolder = getOrCreateSubFolder_(dateFolder, subject || 'Chung');

  var decoded = Utilities.base64Decode(fileBase64);
  var safeName = (studentId ? studentId + '_' : '') + (fileName || ('file_' + Date.now()));
  var blob = Utilities.newBlob(decoded, mimeType || 'application/octet-stream', safeName);
  var file = subjectFolder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

function getSubmissionHeaders_() {
  return [
    'submissionId', 'taskId', 'date', 'subject', 'studentId', 'studentCode', 'studentName',
    'type', 'mindmapJson', 'mindmapBranches', 'keywords', 'mediaUrl', 'driveFileUrl', 'fileName', 'mimeType',
    'fileSize', 'fileHash', 'mediaHash', 'imageFingerprint', 'videoLink', 'durationSec', 'submittedAt',
  ];
}

function parseMindmapRaw_(raw) {
  var cur = raw;
  for (var depth = 0; depth < 3; depth++) {
    if (cur === null || cur === undefined) return null;
    if (typeof cur !== 'string') return cur;
    var trimmed = cur.trim();
    if (!trimmed) return null;
    try {
      cur = JSON.parse(trimmed);
    } catch (err) {
      return null;
    }
  }
  return (cur !== null && cur !== undefined) ? cur : null;
}

function isNonEmptyMindmapValue_(parsed) {
  if (!parsed) return false;
  if (Object.prototype.toString.call(parsed) === '[object Array]') {
    return parsed.length > 0;
  }
  if (typeof parsed === 'object') {
    if (parsed.nodes && Object.prototype.toString.call(parsed.nodes) === '[object Array]' && parsed.nodes.length > 0) {
      return true;
    }
    var nested = parsed.branches || parsed.mindmapBranches || parsed.children || parsed.items || parsed.data;
    if (nested && Object.prototype.toString.call(nested) === '[object Array]' && nested.length > 0) {
      return true;
    }
    if (parsed.title || parsed.label || parsed.text || parsed.name) {
      return true;
    }
  }
  return false;
}

function normalizeMindmapStringFromCandidates_(candidates) {
  for (var i = 0; i < candidates.length; i++) {
    var cand = candidates[i];
    if (cand === null || cand === undefined || cand === '') continue;
    var parsed = parseMindmapRaw_(cand);
    if (isNonEmptyMindmapValue_(parsed)) {
      return JSON.stringify(parsed);
    }
  }
  return '[]';
}

function inferSubmissionType_(rawType, mimeType, fileName, mediaUrl, videoLink, mindmapRaw) {
  var t = String(rawType || '').trim().toLowerCase();
  var mime = String(mimeType || '').trim().toLowerCase();
  var fname = String(fileName || '').trim().toLowerCase();
  var url = String(mediaUrl || '').trim();
  var vlink = String(videoLink || '').trim();
  var parsedMindmap = parseMindmapRaw_(mindmapRaw);
  var hasMindmap = isNonEmptyMindmapValue_(parsedMindmap);
  var hasAnyMediaRef = Boolean(url || vlink || mime || fname);

  if (t === 'mindmap' && (hasMindmap || !hasAnyMediaRef)) {
    return 'mindmap';
  }
  if ((t === 'image' || t === 'audio' || t === 'video') && (hasAnyMediaRef || !hasMindmap)) {
    return t;
  }
  if (hasMindmap && !hasAnyMediaRef) {
    return 'mindmap';
  }

  if (mime.indexOf('image/') === 0 || /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif)$/i.test(fname)) {
    return 'image';
  }
  if (mime.indexOf('audio/') === 0 || /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(fname)) {
    return 'audio';
  }
  if (mime.indexOf('video/') === 0 || /\.(mp4|mov|avi|mkv|m4v|3gp)$/i.test(fname) || vlink) {
    return 'video';
  }
  if (mime.indexOf('webm') !== -1 || /\.webm$/i.test(fname)) {
    return 'audio';
  }
  if (url && !hasMindmap) {
    return 'image';
  }
  return 'mindmap';
}

function saveSubmission_(body) {
  var headers = getSubmissionHeaders_();
  var sheet = getOrCreateSheet_(SHEET_SUBMISSIONS, headers);
  var colHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
    return String(h).trim();
  });

  var submissionId = String(body.submissionId || ('sub_' + Date.now())).trim();
  var dateNormalized = normalizeDateStr_(body.date);
  var mediaUrl = String(body.mediaUrl || body.driveFileUrl || body.videoLink || '').trim();
  var studentCode = String(body.studentCode || body.studentId || '').trim();
  var studentId = String(body.studentId || studentCode || '').trim();

  if (body.fileBase64) {
    mediaUrl = saveMediaToDrive_(
      dateNormalized,
      String(body.subject || ''),
      studentId || String(body.studentName || ''),
      String(body.fileName || ''),
      String(body.mimeType || ''),
      String(body.fileBase64)
    );
  }

  var mindmapStr = normalizeMindmapStringFromCandidates_([
    body.mindmapJson,
    body.mindmapBranches,
    body.mindmap,
    body.mindmapData,
    body.soDoTuDuy,
    body.nodes ? { nodes: body.nodes, edges: body.edges || body.links || [] } : null,
  ]);
  var finalType = inferSubmissionType_(
    body.type,
    body.mimeType,
    body.fileName,
    mediaUrl,
    body.videoLink,
    mindmapStr
  );

  var recordMap = {
    submissionId: submissionId,
    taskId: String(body.taskId || '').trim(),
    date: "'" + dateNormalized,
    subject: String(body.subject || '').trim(),
    studentId: studentId,
    studentCode: studentCode,
    studentName: String(body.studentName || '').trim(),
    type: finalType,
    mindmapBranches: mindmapStr,
    mindmapJson: mindmapStr,
    keywords: String(body.keywords || ''),
    mediaUrl: mediaUrl,
    driveFileUrl: mediaUrl,
    fileName: String(body.fileName || ''),
    mimeType: String(body.mimeType || ''),
    fileSize: Number(body.fileSize || 0),
    fileHash: String(body.fileHash || ''),
    mediaHash: String(body.mediaHash || ''),
    imageFingerprint: String(body.imageFingerprint || ''),
    videoLink: String(body.videoLink || ''),
    durationSec: Number(body.durationSec || 0),
    submittedAt: String(body.submittedAt || new Date().toISOString()),
  };

  var rowValues = colHeaders.map(function (h) {
    return recordMap.hasOwnProperty(h) ? recordMap[h] : '';
  });

  var rows = sheet.getDataRange().getValues();
  var idColIdx = colHeaders.indexOf('submissionId');
  if (idColIdx >= 0) {
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][idColIdx]).trim() === submissionId) {
        sheet.getRange(i + 1, 1, 1, colHeaders.length).setValues([rowValues]);
        return { submissionId: submissionId, mediaUrl: mediaUrl, mindmapJson: mindmapStr };
      }
    }
  }

  sheet.appendRow(rowValues);
  return { submissionId: submissionId, mediaUrl: mediaUrl, mindmapJson: mindmapStr };
}

function pickColValue_(obj, objLower, keys) {
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (obj.hasOwnProperty(k) && obj[k] !== '' && obj[k] !== null && obj[k] !== undefined) {
      return obj[k];
    }
    var lk = k.toLowerCase();
    if (objLower.hasOwnProperty(lk) && objLower[lk] !== '' && objLower[lk] !== null && objLower[lk] !== undefined) {
      return objLower[lk];
    }
  }
  return '';
}

function readSubmissionsFromSheet_(sheet, sheetTag) {
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var out = [];

  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var obj = {};
    var objLower = {};
    for (var c = 0; c < colHeaders.length; c++) {
      var hdr = colHeaders[c];
      if (!hdr) continue;
      obj[hdr] = row[c];
      objLower[hdr.toLowerCase()] = row[c];
    }

    var rawSubmittedAt = pickColValue_(obj, objLower, ['submittedAt', 'createdAt', 'timestamp', 'updatedAt']);
    var submittedAtStr = rawSubmittedAt
      ? (Object.prototype.toString.call(rawSubmittedAt) === '[object Date]'
          ? rawSubmittedAt.toISOString()
          : String(rawSubmittedAt).trim())
      : '';

    var rawDate = pickColValue_(obj, objLower, ['date', 'ngay', 'studyDate']);
    var dateVal = normalizeDateStr_(rawDate) || normalizeDateStr_(submittedAtStr);

    var studentCodeVal = String(pickColValue_(obj, objLower, ['studentCode', 'code', 'maHS', 'maHocSinh']) || '').trim();
    var studentIdVal = String(pickColValue_(obj, objLower, ['studentId', 'idHS']) || studentCodeVal || '').trim();
    var studentNameVal = String(pickColValue_(obj, objLower, ['studentName', 'name', 'hoTen', 'hoVaTen', 'tenHS', 'fullName']) || studentCodeVal || studentIdVal || '').trim();
    var subjectVal = String(pickColValue_(obj, objLower, ['subject', 'mon', 'monHoc', 'subjectName']) || '').trim();

    // Never drop rows solely because studentCode, taskId, fileName, driveFileUrl, or mindmapJson is empty.
    // Skip only genuinely blank rows with neither student identity nor date.
    if (!dateVal || (!studentNameVal && !studentCodeVal && !studentIdVal)) continue;

    var rawSubmissionId = String(pickColValue_(obj, objLower, ['submissionId', 'id']) || '').trim();
    var fallbackIdSeed = (studentCodeVal || studentIdVal || studentNameVal).replace(/\s+/g, '');
    var submissionIdVal = rawSubmissionId || (
      'row_' + (sheetTag || 'bn') + '_' + (i + 1) + '_' + dateVal + '_' +
      subjectVal.replace(/\s+/g, '') + '_' + fallbackIdSeed
    );

    var mediaUrlVal = String(pickColValue_(obj, objLower, ['mediaUrl', 'driveFileUrl', 'fileUrl', 'driveUrl', 'url']) || '').trim();
    var driveFileUrlVal = String(pickColValue_(obj, objLower, ['driveFileUrl', 'driveUrl', 'fileUrl']) || mediaUrlVal || '').trim();
    var videoLinkVal = String(pickColValue_(obj, objLower, ['videoLink', 'videoUrl']) || '').trim();
    var fileNameVal = String(pickColValue_(obj, objLower, ['fileName', 'tenTep']) || '').trim();
    var mimeTypeVal = String(pickColValue_(obj, objLower, ['mimeType']) || '').trim();
    var mindmapStr = normalizeMindmapStringFromCandidates_([
      pickColValue_(obj, objLower, ['mindmapJson']),
      pickColValue_(obj, objLower, ['mindmapBranches']),
      pickColValue_(obj, objLower, ['mindmap']),
      pickColValue_(obj, objLower, ['mindmapData']),
      pickColValue_(obj, objLower, ['soDoTuDuy']),
    ]);
    var rawTypeVal = pickColValue_(obj, objLower, ['type', 'loai', 'format']);

    var finalType = inferSubmissionType_(
      rawTypeVal,
      mimeTypeVal,
      fileNameVal,
      mediaUrlVal || driveFileUrlVal,
      videoLinkVal,
      mindmapStr
    );

    out.push({
      submissionId: submissionIdVal,
      taskId: String(pickColValue_(obj, objLower, ['taskId']) || '').trim(),
      date: dateVal,
      subject: subjectVal || 'Chưa rõ môn',
      studentId: studentIdVal,
      studentCode: studentCodeVal,
      studentName: studentNameVal,
      type: finalType,
      mindmapJson: mindmapStr,
      mindmapBranches: mindmapStr,
      keywords: String(pickColValue_(obj, objLower, ['keywords', 'tuKhoa', 'yChinh']) || ''),
      mediaUrl: mediaUrlVal || driveFileUrlVal,
      driveFileUrl: driveFileUrlVal,
      fileName: fileNameVal,
      mimeType: mimeTypeVal,
      fileSize: Number(pickColValue_(obj, objLower, ['fileSize']) || 0),
      fileHash: String(pickColValue_(obj, objLower, ['fileHash']) || ''),
      mediaHash: String(pickColValue_(obj, objLower, ['mediaHash']) || ''),
      imageFingerprint: String(pickColValue_(obj, objLower, ['imageFingerprint']) || ''),
      videoLink: videoLinkVal,
      durationSec: Number(pickColValue_(obj, objLower, ['durationSec']) || 0),
      submittedAt: submittedAtStr,
    });
  }
  return out;
}

function readSubmissions_() {
  var sheet = getOrCreateSheet_(SHEET_SUBMISSIONS, getSubmissionHeaders_());
  var mainSubs = readSubmissionsFromSheet_(sheet, 'bn');

  // Also merge any non-duplicate rows from legacy "Submissions" sheet if present
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var legacySheet = ss.getSheetByName('Submissions');
  if (!legacySheet || legacySheet.getLastRow() <= 1) {
    return mainSubs;
  }

  var byId = {};
  mainSubs.forEach(function (s) { byId[s.submissionId] = true; });
  readSubmissionsFromSheet_(legacySheet, 'leg').forEach(function (s) {
    if (!byId[s.submissionId]) {
      byId[s.submissionId] = true;
      mainSubs.push(s);
    }
  });
  return mainSubs;
}

function getClassLogHeaders_() {
  return [
    'logId', 'date', 'subject', 'lessonTitle', 'taughtSection',
    'progressStatus', 'note', 'recordedBy', 'updatedAt',
  ];
}

function saveClassLog_(log) {
  var headers = getClassLogHeaders_();
  var sheet = getOrCreateSheet_(SHEET_CLASS_LOGS, headers);
  var colHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
    return String(h).trim();
  });

  var dateNormalized = normalizeDateStr_(log.date);
  var subjectStr = String(log.subject || '').trim();
  var logId = String(log.logId || ('log_' + dateNormalized + '_' + subjectStr.toLowerCase().replace(/\s+/g, '')));

  var noteVal = log.note !== undefined ? String(log.note || '') : String(log.progressNote || '');
  var recordedByVal = log.recordedBy !== undefined ? String(log.recordedBy || '') : String(log.recorderName || '');
  var lessonTitleVal = log.lessonTitle !== undefined
    ? String(log.lessonTitle || '')
    : String(log.content || log.lesson || '');
  var taughtSectionVal = log.taughtSection !== undefined
    ? String(log.taughtSection || '')
    : String(log.section || '');

  var recordMap = {
    logId: logId,
    date: "'" + dateNormalized,
    subject: subjectStr,
    lessonTitle: lessonTitleVal,
    taughtSection: taughtSectionVal,
    progressStatus: String(log.progressStatus || 'completed'),
    note: noteVal,
    progressNote: noteVal,
    recordedBy: recordedByVal,
    recorderName: recordedByVal,
    updatedAt: String(log.updatedAt || new Date().toISOString()),
  };

  var rowValues = colHeaders.map(function (h) {
    return recordMap.hasOwnProperty(h) ? recordMap[h] : '';
  });

  var rows = sheet.getDataRange().getValues();
  var idColIdx = colHeaders.indexOf('logId');
  var dateColIdx = colHeaders.indexOf('date');
  var subjectColIdx = colHeaders.indexOf('subject');

  for (var i = 1; i < rows.length; i++) {
    var matchById = idColIdx >= 0 && String(rows[i][idColIdx]) === logId;
    var matchComposite =
      !log.logId &&
      dateColIdx >= 0 &&
      subjectColIdx >= 0 &&
      normalizeDateStr_(rows[i][dateColIdx]) === dateNormalized &&
      String(rows[i][subjectColIdx]).trim().toLowerCase() === subjectStr.toLowerCase();
    if (matchById || matchComposite) {
      sheet.getRange(i + 1, 1, 1, colHeaders.length).setValues([rowValues]);
      return { logId: logId };
    }
  }

  sheet.appendRow(rowValues);
  return { logId: logId };
}

function deleteClassLog_(logId, date, subject) {
  var sheet = getOrCreateSheet_(SHEET_CLASS_LOGS, getClassLogHeaders_());
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return;
  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var idColIdx = colHeaders.indexOf('logId');
  var dateColIdx = colHeaders.indexOf('date');
  var subjectColIdx = colHeaders.indexOf('subject');

  for (var i = data.length - 1; i >= 1; i--) {
    var matchById = logId && idColIdx >= 0 && String(data[i][idColIdx]) === String(logId);
    var matchComposite =
      !logId &&
      date &&
      subject &&
      dateColIdx >= 0 &&
      subjectColIdx >= 0 &&
      normalizeDateStr_(data[i][dateColIdx]) === normalizeDateStr_(date) &&
      String(data[i][subjectColIdx]).trim().toLowerCase() === String(subject).trim().toLowerCase();
    if (matchById || matchComposite) {
      sheet.deleteRow(i + 1);
    }
  }
}

function readClassLogsFromSheet_(sheet) {
  var data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var out = [];
  for (var i = 1; i < data.length; i++) {
    var row = data[i];
    var obj = {};
    for (var c = 0; c < colHeaders.length; c++) {
      obj[colHeaders[c]] = row[c];
    }
    var dateVal = normalizeDateStr_(obj.date);
    var subjectVal = String(obj.subject || '').trim();
    var logIdVal = String(obj.logId || (dateVal && subjectVal ? ('log_' + dateVal + '_' + subjectVal.toLowerCase().replace(/\s+/g, '')) : ''));
    if (!logIdVal || !subjectVal) continue;
    out.push({
      logId: logIdVal,
      date: dateVal,
      subject: subjectVal,
      lessonTitle: String(obj.lessonTitle || obj.content || obj.lesson || ''),
      taughtSection: String(obj.taughtSection || obj.section || ''),
      progressStatus: String(obj.progressStatus || 'completed'),
      note: String(obj.note !== undefined && obj.note !== '' ? obj.note : (obj.progressNote || '')),
      recordedBy: String(obj.recordedBy !== undefined && obj.recordedBy !== '' ? obj.recordedBy : (obj.recorderName || '')),
      updatedAt: String(obj.updatedAt || ''),
    });
  }
  return out;
}

function readClassLogs_() {
  var sheet = getOrCreateSheet_(SHEET_CLASS_LOGS, getClassLogHeaders_());
  var mainLogs = readClassLogsFromSheet_(sheet);

  // Also merge any legacy sheet named "ClassLogs" if present so older test rows are not orphaned
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var legacySheet = ss.getSheetByName('ClassLogs');
  if (!legacySheet || legacySheet.getLastRow() <= 1) {
    return mainLogs;
  }

  var byId = {};
  mainLogs.forEach(function (l) { byId[l.logId] = l; });
  readClassLogsFromSheet_(legacySheet).forEach(function (l) {
    if (!byId[l.logId]) {
      byId[l.logId] = l;
      mainLogs.push(l);
    }
  });
  return mainLogs;
}
