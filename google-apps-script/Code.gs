/**
 * Google Apps Script Backend chuẩn cho ứng dụng "Sổ Tay Ôn Bài" (Lớp 44 học sinh)
 * - Hỗ trợ GET: action=getAll, action=getByDate&date=...&subject=...
 * - Hỗ trợ POST: action=saveStudents, saveTask, deleteTask, submitWork, saveClassLog, deleteClassLog
 * - Lưu trữ bền vững lên Google Sheets (Students, Tasks, Submissions, NhatKyLop, Settings)
 * - Lưu tệp đa phương tiện (hình ảnh, âm thanh, video) lên Google Drive phân thư mục theo Ngày / Môn
 * - Khử trùng lặp theo submissionId (upsert) & ép định dạng chuỗi cho cột ngày để tránh lệch múi giờ.
 */

var DRIVE_ROOT_FOLDER_NAME = 'SoTayOnBai_Lop44';
var SHEET_STUDENTS = 'Students';
var SHEET_TASKS = 'Tasks';
var SHEET_SUBMISSIONS = 'Submissions';
var SHEET_CLASS_LOGS = 'NhatKyLop';
var SHEET_SETTINGS = 'Settings';

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || 'getAll');

    if (action === 'getByDate') {
      var date = normalizeDateStr_(params.date || '');
      var subject = String(params.subject || '').trim().toLowerCase();
      var allTasks = readTasks_();
      var allSubs = readSubmissions_();
      var allLogs = readClassLogs_();

      var filteredTasks = allTasks.filter(function (t) {
        if (date && t.date !== date) return false;
        if (subject && String(t.subject || '').toLowerCase() !== subject) return false;
        return true;
      });
      var filteredSubs = allSubs.filter(function (s) {
        if (date && s.date !== date) return false;
        if (subject && String(s.subject || '').toLowerCase() !== subject) return false;
        return true;
      });
      var filteredLogs = allLogs.filter(function (l) {
        if (date && l.date !== date) return false;
        if (subject && String(l.subject || '').toLowerCase() !== subject) return false;
        return true;
      });

      return jsonResponse_({
        ok: true,
        tasks: filteredTasks,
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
      className: readClassName_(),
      students: readStudents_(),
      tasks: readTasks_(),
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
      saveStudents_(body.students || [], body.className || '');
      return jsonResponse_({ ok: true, count: (body.students || []).length });
    }

    if (action === 'saveTask') {
      saveTask_(body);
      return jsonResponse_({ ok: true, taskId: body.taskId || '' });
    }

    if (action === 'deleteTask') {
      deleteTask_(body.taskId, body.date, body.subject);
      return jsonResponse_({ ok: true, deletedTaskId: body.taskId || '' });
    }

    if (action === 'submitWork') {
      var saved = saveSubmission_(body);
      return jsonResponse_({
        ok: true,
        submissionId: saved.submissionId,
        mediaUrl: saved.mediaUrl || '',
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
    // Ensure any newly added columns exist in header row
    var existingHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    headers.forEach(function (h) {
      if (existingHeaders.indexOf(h) === -1) {
        sheet.getRange(1, sheet.getLastColumn() + 1).setValue(h);
        existingHeaders.push(h);
      }
    });
  }
  return sheet;
}

function normalizeDateStr_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]') {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && s.indexOf('T') === -1) {
    return s.slice(0, 10);
  }
  var parsed = new Date(s);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return s.slice(0, 10);
}

function readClassName_() {
  var sheet = getOrCreateSheet_(SHEET_SETTINGS, ['key', 'value']);
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === 'className' && rows[i][1]) {
      return String(rows[i][1]);
    }
  }
  return 'Lớp chủ nhiệm · Sĩ số 44';
}

function saveStudents_(students, className) {
  if (className) {
    var settingsSheet = getOrCreateSheet_(SHEET_SETTINGS, ['key', 'value']);
    var sRows = settingsSheet.getDataRange().getValues();
    var updated = false;
    for (var i = 1; i < sRows.length; i++) {
      if (String(sRows[i][0]) === 'className') {
        settingsSheet.getRange(i + 1, 2).setValue(String(className));
        updated = true;
        break;
      }
    }
    if (!updated) {
      settingsSheet.appendRow(['className', String(className)]);
    }
  }

  var headers = ['id', 'stt', 'name', 'note'];
  var sheet = getOrCreateSheet_(SHEET_STUDENTS, headers);
  if (sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).clearContent();
  }
  var values = students.slice(0, 44).map(function (st, idx) {
    var stt = Number(st.stt) || (idx + 1);
    return [
      String(st.id || ('HS' + ('0' + stt).slice(-2))),
      stt,
      String(st.name || ''),
      String(st.note || ''),
    ];
  });
  if (values.length > 0) {
    sheet.getRange(2, 1, values.length, headers.length).setValues(values);
  }
}

function readStudents_() {
  var sheet = getOrCreateSheet_(SHEET_STUDENTS, ['id', 'stt', 'name', 'note']);
  var rows = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0] && !rows[i][2]) continue;
    out.push({
      id: String(rows[i][0]),
      stt: Number(rows[i][1]) || i,
      name: String(rows[i][2]),
      note: rows[i][3] ? String(rows[i][3]) : '',
    });
  }
  return out;
}

function saveTask_(task) {
  var headers = ['taskId', 'date', 'subject', 'lessonTitle', 'focusContent', 'deadline', 'suggestedMindmap', 'updatedAt'];
  var sheet = getOrCreateSheet_(SHEET_TASKS, headers);
  var rows = sheet.getDataRange().getValues();
  var taskId = String(task.taskId || ('task_' + Date.now()));
  var dateStr = "'" + normalizeDateStr_(task.date);
  var rowValues = [
    taskId,
    dateStr,
    String(task.subject || ''),
    String(task.lessonTitle || ''),
    String(task.focusContent || ''),
    String(task.deadline || ''),
    JSON.stringify(task.suggestedMindmap || []),
    String(task.updatedAt || new Date().toISOString()),
  ];

  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === taskId) {
      sheet.getRange(i + 1, 1, 1, headers.length).setValues([rowValues]);
      return;
    }
  }
  sheet.appendRow(rowValues);
}

function deleteTask_(taskId, date, subject) {
  var sheet = getOrCreateSheet_(SHEET_TASKS, ['taskId', 'date', 'subject', 'lessonTitle', 'focusContent', 'deadline', 'suggestedMindmap', 'updatedAt']);
  var rows = sheet.getDataRange().getValues();
  for (var i = rows.length - 1; i >= 1; i--) {
    var matchById = taskId && String(rows[i][0]) === String(taskId);
    var matchByComposite = !taskId && date && subject &&
      normalizeDateStr_(rows[i][1]) === normalizeDateStr_(date) &&
      String(rows[i][2]).toLowerCase() === String(subject).toLowerCase();
    if (matchById || matchByComposite) {
      sheet.deleteRow(i + 1);
    }
  }
}

function readTasks_() {
  var sheet = getOrCreateSheet_(SHEET_TASKS, ['taskId', 'date', 'subject', 'lessonTitle', 'focusContent', 'deadline', 'suggestedMindmap', 'updatedAt']);
  var rows = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    if (!rows[i][0]) continue;
    out.push({
      taskId: String(rows[i][0]),
      date: normalizeDateStr_(rows[i][1]),
      subject: String(rows[i][2] || ''),
      lessonTitle: String(rows[i][3] || ''),
      focusContent: String(rows[i][4] || ''),
      deadline: String(rows[i][5] || ''),
      suggestedMindmap: rows[i][6] ? String(rows[i][6]) : '[]',
      updatedAt: String(rows[i][7] || ''),
    });
  }
  return out;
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

function saveSubmission_(body) {
  var headers = [
    'submissionId', 'taskId', 'date', 'subject', 'studentId', 'studentName',
    'type', 'mindmapBranches', 'keywords', 'mediaUrl', 'fileName', 'mimeType',
    'fileSize', 'fileHash', 'mediaHash', 'imageFingerprint', 'videoLink', 'durationSec', 'submittedAt',
  ];
  var sheet = getOrCreateSheet_(SHEET_SUBMISSIONS, headers);
  var colHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

  var submissionId = String(body.submissionId || ('sub_' + Date.now()));
  var dateNormalized = normalizeDateStr_(body.date);
  var mediaUrl = String(body.mediaUrl || body.videoLink || '');

  if (body.fileBase64) {
    mediaUrl = saveMediaToDrive_(
      dateNormalized,
      String(body.subject || ''),
      String(body.studentId || ''),
      String(body.fileName || ''),
      String(body.mimeType || ''),
      String(body.fileBase64)
    );
  }

  var recordMap = {
    submissionId: submissionId,
    taskId: String(body.taskId || ''),
    date: "'" + dateNormalized,
    subject: String(body.subject || ''),
    studentId: String(body.studentId || ''),
    studentName: String(body.studentName || ''),
    type: String(body.type || 'mindmap'),
    mindmapBranches: JSON.stringify(body.mindmapBranches || []),
    keywords: String(body.keywords || ''),
    mediaUrl: mediaUrl,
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
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][idColIdx]) === submissionId) {
      sheet.getRange(i + 1, 1, 1, colHeaders.length).setValues([rowValues]);
      return { submissionId: submissionId, mediaUrl: mediaUrl };
    }
  }

  sheet.appendRow(rowValues);
  return { submissionId: submissionId, mediaUrl: mediaUrl };
}

function readSubmissions_() {
  var headers = [
    'submissionId', 'taskId', 'date', 'subject', 'studentId', 'studentName',
    'type', 'mindmapBranches', 'keywords', 'mediaUrl', 'fileName', 'mimeType',
    'fileSize', 'fileHash', 'mediaHash', 'imageFingerprint', 'videoLink', 'durationSec', 'submittedAt',
  ];
  var sheet = getOrCreateSheet_(SHEET_SUBMISSIONS, headers);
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
    if (!obj.submissionId || !obj.studentId) continue;

    out.push({
      submissionId: String(obj.submissionId),
      taskId: obj.taskId ? String(obj.taskId) : '',
      date: normalizeDateStr_(obj.date),
      subject: String(obj.subject || ''),
      studentId: String(obj.studentId),
      studentName: String(obj.studentName || obj.studentId),
      type: String(obj.type || 'mindmap'),
      mindmapBranches: obj.mindmapBranches ? String(obj.mindmapBranches) : '[]',
      keywords: String(obj.keywords || ''),
      mediaUrl: obj.mediaUrl ? String(obj.mediaUrl) : '',
      fileName: obj.fileName ? String(obj.fileName) : '',
      mimeType: obj.mimeType ? String(obj.mimeType) : '',
      fileSize: Number(obj.fileSize || 0),
      fileHash: obj.fileHash ? String(obj.fileHash) : '',
      mediaHash: obj.mediaHash ? String(obj.mediaHash) : '',
      imageFingerprint: obj.imageFingerprint ? String(obj.imageFingerprint) : '',
      videoLink: obj.videoLink ? String(obj.videoLink) : '',
      durationSec: Number(obj.durationSec || 0),
      submittedAt: String(obj.submittedAt || ''),
    });
  }
  return out;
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
