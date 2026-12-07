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
        dismissedAlertIds: readDismissedAlertIds_(),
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
      dismissedAlertIds: readDismissedAlertIds_(),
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
      return jsonResponse_({
        ok: true,
        taskId: savedTask.taskId,
        attachments: savedTask.attachments || [],
      });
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

    if (action === 'uploadAttachment') {
      var upDate = normalizeDateStr_(body.date);
      var upSubject = String(body.subject || 'Chung').trim();
      var upCategory = String(body.category || 'submission').trim();
      var upOwner = String(body.ownerTag || body.studentId || body.recordedBy || '').trim();
      var upFileName = String(body.fileName || ('file_' + Date.now())).trim();
      var upMimeType = resolveMimeTypeFromName_(upFileName, body.mimeType);
      var upBase64 = stripBase64DataPrefix_(body.fileBase64);
      if (!upBase64) {
        return jsonResponse_({ ok: false, error: 'Thiếu dữ liệu tệp fileBase64 để tải lên Drive.' });
      }
      var upUrl = upCategory === 'guide'
        ? saveGuideMediaToDrive_(upDate, upSubject, upOwner || 'HuongDan', upFileName, upMimeType, upBase64)
        : saveMediaToDrive_(upDate, upSubject, upOwner, upFileName, upMimeType, upBase64);
      return jsonResponse_({
        ok: true,
        fileId: String(body.fileId || ''),
        url: upUrl,
        driveFileUrl: upUrl,
        fileName: upFileName,
        mimeType: upMimeType,
        fileSize: Number(body.fileSize || 0),
      });
    }

    if (action === 'submitWork') {
      var saved = saveSubmission_(body);
      return jsonResponse_({
        ok: true,
        submissionId: saved.submissionId,
        mediaUrl: saved.mediaUrl || '',
        mindmapJson: saved.mindmapJson || '[]',
        attachments: saved.attachments || [],
      });
    }

    if (action === 'reviewSubmission') {
      var reviewed = reviewSubmission_(body);
      return jsonResponse_({
        ok: reviewed.ok,
        submissionId: reviewed.submissionId,
        reviewStatus: reviewed.reviewStatus,
        reviewNote: reviewed.reviewNote,
        reviewedBy: reviewed.reviewedBy,
        reviewedAt: reviewed.reviewedAt,
        error: reviewed.error || '',
      });
    }

    if (action === 'saveClassLog') {
      var savedLog = saveClassLog_(body);
      return jsonResponse_({
        ok: true,
        logId: savedLog.logId,
        attachments: savedLog.attachments || [],
      });
    }

    if (action === 'deleteClassLog') {
      deleteClassLog_(body.logId, body.date, body.subject);
      return jsonResponse_({ ok: true, deletedLogId: body.logId || '' });
    }

    if (action === 'dismissDuplicateAlerts') {
      var incomingIds = Array.isArray(body.alertIds)
        ? body.alertIds
        : body.alertId
          ? [body.alertId]
          : [];
      var updatedDismissed = addDismissedAlertIds_(incomingIds);
      return jsonResponse_({
        ok: true,
        dismissedAlertIds: updatedDismissed,
      });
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

function readDismissedAlertIds_() {
  var out = [];
  var seen = {};
  var keys = ['dismissedAlertIds', 'dismissedAlertIds_2', 'dismissedAlertIds_3', 'dismissedAlertIds_4'];
  keys.forEach(function (k) {
    var raw = readSetting_(k);
    if (!raw) return;
    try {
      var parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      parsed.forEach(function (id) {
        var clean = String(id || '').trim();
        if (clean && !seen[clean]) {
          seen[clean] = true;
          out.push(clean);
        }
      });
    } catch (e) {
      // ignore malformed chunk
    }
  });
  return out;
}

function addDismissedAlertIds_(alertIds) {
  var existing = readDismissedAlertIds_();
  var seen = {};
  existing.forEach(function (id) {
    seen[id] = true;
  });

  if (Array.isArray(alertIds)) {
    alertIds.forEach(function (rawId) {
      var clean = String(rawId || '').trim();
      if (clean && !seen[clean]) {
        seen[clean] = true;
        existing.push(clean);
      }
    });
  }

  // Keep up to 2000 most recent dismissed alert IDs, split safely across Settings rows (<40k chars/cell)
  if (existing.length > 2000) {
    existing = existing.slice(existing.length - 2000);
  }

  var chunks = [];
  var currentChunk = [];
  for (var i = 0; i < existing.length; i++) {
    currentChunk.push(existing[i]);
    if (JSON.stringify(currentChunk).length > 38000) {
      currentChunk.pop();
      chunks.push(currentChunk);
      currentChunk = [existing[i]];
    }
  }
  if (currentChunk.length > 0 || chunks.length === 0) {
    chunks.push(currentChunk);
  }

  var keys = ['dismissedAlertIds', 'dismissedAlertIds_2', 'dismissedAlertIds_3', 'dismissedAlertIds_4'];
  for (var kIdx = 0; kIdx < keys.length; kIdx++) {
    if (kIdx < chunks.length) {
      writeSetting_(keys[kIdx], JSON.stringify(chunks[kIdx]));
    } else if (readSetting_(keys[kIdx])) {
      writeSetting_(keys[kIdx], '[]');
    }
  }
  return existing;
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
  return ['taskId', 'date', 'subject', 'lessonTitle', 'focusContent', 'deadline', 'suggestedMindmap', 'attachmentsJson', 'updatedAt'];
}

function saveTask_(task) {
  var headers = getTaskHeaders_();
  var sheet = getOrCreateSheet_(SHEET_TASKS, headers);
  var colHeaders = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (h) {
    return String(h).trim();
  });

  var taskId = String(task.taskId || task.id || ('task_' + Date.now())).trim();
  var dateNormalized = normalizeDateStr_(task.date);
  var subjectStr = String(task.subject || '').trim();

  // If this taskId was previously marked deleted, unmark it because it is being explicitly saved now
  removeDeletedTaskId_(taskId);

  var mergedAttachments = processFilesToUploadAndMerge_(
    task.attachments !== undefined ? task.attachments : task.attachmentsJson,
    task.filesToUpload,
    'guide',
    dateNormalized,
    subjectStr,
    'GV_HuongDan'
  );

  var recordMap = {
    taskId: taskId,
    id: taskId,
    date: "'" + dateNormalized,
    subject: subjectStr,
    lessonTitle: String(task.lessonTitle || '').trim(),
    focusContent: String(task.focusContent || '').trim(),
    deadline: String(task.deadline || '').trim(),
    suggestedMindmap: JSON.stringify(task.suggestedMindmap || []),
    attachmentsJson: JSON.stringify(mergedAttachments),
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
      return { taskId: taskId, attachments: mergedAttachments };
    }
  }
  sheet.appendRow(rowValues);
  return { taskId: taskId, attachments: mergedAttachments };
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

    var taskAtts = parseAttachmentsRaw_(obj.attachmentsJson || obj.attachments);

    out.push({
      taskId: rawTaskId,
      date: dateVal,
      subject: subjectVal,
      lessonTitle: String(obj.lessonTitle || obj.title || ''),
      focusContent: String(obj.focusContent || obj.description || ''),
      deadline: String(obj.deadline || ''),
      suggestedMindmap: obj.suggestedMindmap ? String(obj.suggestedMindmap) : '[]',
      attachments: taskAtts,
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

var GS_EXT_MIME_MAP_ = {
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pps: 'application/vnd.ms-powerpoint',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv',
  txt: 'text/plain',
  rtf: 'application/rtf',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  aac: 'audio/aac',
  flac: 'audio/flac',
  wma: 'audio/x-ms-wma',
  amr: 'audio/amr',
  opus: 'audio/opus',
  webm: 'audio/webm',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  zip: 'application/zip',
  rar: 'application/vnd.rar',
  '7z': 'application/x-7z-compressed'
};

function resolveMimeTypeFromName_(fileName, rawMime) {
  var clean = String(rawMime || '').split(';')[0].trim().toLowerCase();
  if (clean && clean !== 'application/octet-stream' && clean !== 'binary/octet-stream') {
    return clean;
  }
  var m = String(fileName || '').trim().toLowerCase().match(/\.([a-z0-9]{1,6})$/);
  if (m && GS_EXT_MIME_MAP_.hasOwnProperty(m[1])) {
    return GS_EXT_MIME_MAP_[m[1]];
  }
  return clean || 'application/octet-stream';
}

function stripBase64DataPrefix_(rawBase64) {
  var s = String(rawBase64 || '').trim();
  if (!s) return '';
  if (s.indexOf('data:') === 0) {
    var bIdx = s.indexOf(';base64,');
    if (bIdx !== -1) {
      s = s.slice(bIdx + 8);
    } else {
      var cIdx = s.indexOf(',');
      if (cIdx !== -1) s = s.slice(cIdx + 1);
    }
  }
  return s.replace(/\s+/g, '');
}

function saveGuideMediaToDrive_(dateStr, subject, prefixTag, fileName, mimeType, fileBase64) {
  var rootIt = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER_NAME);
  var root = rootIt.hasNext() ? rootIt.next() : DriveApp.createFolder(DRIVE_ROOT_FOLDER_NAME);
  var guideFolder = getOrCreateSubFolder_(root, 'TaiLieu_HuongDan');
  var dateFolder = getOrCreateSubFolder_(guideFolder, dateStr || 'Khac');
  var subjectFolder = getOrCreateSubFolder_(dateFolder, subject || 'Chung');

  var cleanBase64 = stripBase64DataPrefix_(fileBase64);
  var decoded = Utilities.base64Decode(cleanBase64);
  var safeName = (prefixTag ? prefixTag + '_' : '') + (fileName || ('tailieu_' + Date.now()));
  var resolvedMime = resolveMimeTypeFromName_(fileName, mimeType);
  var blob = Utilities.newBlob(decoded, resolvedMime, safeName);
  var file = subjectFolder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

function saveMediaToDrive_(dateStr, subject, studentId, fileName, mimeType, fileBase64) {
  var rootIt = DriveApp.getFoldersByName(DRIVE_ROOT_FOLDER_NAME);
  var root = rootIt.hasNext() ? rootIt.next() : DriveApp.createFolder(DRIVE_ROOT_FOLDER_NAME);
  var dateFolder = getOrCreateSubFolder_(root, dateStr || 'Khac');
  var subjectFolder = getOrCreateSubFolder_(dateFolder, subject || 'Chung');

  var cleanBase64 = stripBase64DataPrefix_(fileBase64);
  var decoded = Utilities.base64Decode(cleanBase64);
  var safeName = (studentId ? studentId + '_' : '') + (fileName || ('file_' + Date.now()));
  var resolvedMime = resolveMimeTypeFromName_(fileName, mimeType);
  var blob = Utilities.newBlob(decoded, resolvedMime, safeName);
  var file = subjectFolder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return 'https://drive.google.com/file/d/' + file.getId() + '/view';
}

function sanitizeAttachmentItem_(item) {
  if (!item || typeof item !== 'object') return null;
  var urlStr = String(item.url || item.driveFileUrl || item.fileUrl || '').trim();
  // Tuyet doi khong ghi chuoi Base64 hoac data: URL vao o Google Sheets
  if (urlStr.indexOf('data:') === 0) {
    urlStr = '';
  }
  var fileName = String(item.fileName || item.name || '').trim();
  if (!fileName && !urlStr) return null;
  return {
    fileId: String(item.fileId || item.id || ('att_' + Date.now() + '_' + Math.floor(Math.random() * 1000))).trim(),
    fileName: fileName || 'tep_dinh_kem',
    mimeType: String(item.mimeType || 'application/octet-stream').trim(),
    fileSize: Number(item.fileSize || 0),
    url: urlStr,
    fileHash: String(item.fileHash || '').trim(),
    mediaHash: String(item.mediaHash || '').trim(),
    imageFingerprint: String(item.imageFingerprint || '').trim(),
    uploadedAt: String(item.uploadedAt || ''),
  };
}

function parseAttachmentsRaw_(raw) {
  if (!raw) return [];
  var parsed = parseMindmapRaw_(raw);
  if (!parsed || Object.prototype.toString.call(parsed) !== '[object Array]') return [];
  var out = [];
  for (var i = 0; i < parsed.length; i++) {
    var clean = sanitizeAttachmentItem_(parsed[i]);
    if (clean) out.push(clean);
  }
  return out;
}

function processFilesToUploadAndMerge_(rawExisting, filesToUpload, category, dateStr, subject, ownerTag) {
  var baseList = parseAttachmentsRaw_(rawExisting);
  var byId = {};
  var ordered = [];
  for (var i = 0; i < baseList.length; i++) {
    byId[baseList[i].fileId] = baseList[i];
    ordered.push(baseList[i]);
  }

  var uploadArr = Object.prototype.toString.call(filesToUpload) === '[object Array]' ? filesToUpload : [];
  for (var j = 0; j < uploadArr.length; j++) {
    var f = uploadArr[j];
    if (!f || !f.fileBase64) continue;
    var fId = String(f.fileId || ('att_' + Date.now() + '_' + j)).trim();
    var fName = String(f.fileName || ('file_' + Date.now())).trim();
    var fMime = String(f.mimeType || 'application/octet-stream').trim();
    var driveUrl = category === 'guide'
      ? saveGuideMediaToDrive_(dateStr, subject, ownerTag || 'HuongDan', fName, fMime, String(f.fileBase64))
      : saveMediaToDrive_(dateStr, subject, ownerTag || '', fName, fMime, String(f.fileBase64));
    var updatedItem = sanitizeAttachmentItem_({
      fileId: fId,
      fileName: fName,
      mimeType: fMime,
      fileSize: Number(f.fileSize || 0),
      url: driveUrl,
      fileHash: f.fileHash || '',
      mediaHash: f.mediaHash || '',
      imageFingerprint: f.imageFingerprint || '',
      uploadedAt: f.uploadedAt || new Date().toISOString(),
    });
    if (!updatedItem) continue;
    if (byId[fId]) {
      for (var k = 0; k < ordered.length; k++) {
        if (ordered[k].fileId === fId) {
          ordered[k] = updatedItem;
          break;
        }
      }
      byId[fId] = updatedItem;
    } else {
      byId[fId] = updatedItem;
      ordered.push(updatedItem);
    }
  }
  return ordered;
}

function getSubmissionHeaders_() {
  return [
    'submissionId', 'taskId', 'date', 'subject', 'studentId', 'studentCode', 'studentName',
    'type', 'mindmapJson', 'mindmapBranches', 'keywords', 'attachmentsJson',
    'mediaUrl', 'driveFileUrl', 'fileName', 'mimeType',
    'fileSize', 'fileHash', 'mediaHash', 'imageFingerprint', 'videoLink', 'durationSec', 'submittedAt',
    'reviewStatus', 'reviewNote', 'reviewedBy', 'reviewedAt',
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

function isDocumentAttachment_(mime, fname) {
  return (
    /\.(doc|docx|xls|xlsx|ppt|pptx|pps|ppsx|pdf|csv|txt|rtf|odt|ods|odp|zip|rar|7z)$/i.test(fname) ||
    mime.indexOf('wordprocessingml') !== -1 ||
    mime.indexOf('msword') !== -1 ||
    mime.indexOf('presentationml') !== -1 ||
    mime.indexOf('ms-powerpoint') !== -1 ||
    mime.indexOf('spreadsheetml') !== -1 ||
    mime.indexOf('ms-excel') !== -1 ||
    mime.indexOf('opendocument') !== -1 ||
    mime.indexOf('pdf') !== -1 ||
    mime.indexOf('text/') === 0
  );
}

function inferSubmissionType_(rawType, mimeType, fileName, mediaUrl, videoLink, mindmapRaw, attachments) {
  var t = String(rawType || '').trim().toLowerCase();
  var mime = String(mimeType || '').trim().toLowerCase();
  var fname = String(fileName || '').trim().toLowerCase();
  var url = String(mediaUrl || '').trim();
  var vlink = String(videoLink || '').trim();
  var parsedMindmap = parseMindmapRaw_(mindmapRaw);
  var hasMindmap = isNonEmptyMindmapValue_(parsedMindmap);
  var attArr = Object.prototype.toString.call(attachments) === '[object Array]' ? attachments : [];
  var hasAnyMediaRef = Boolean(url || vlink || mime || fname || attArr.length > 0);

  if (t === 'file' && hasAnyMediaRef) {
    return 'file';
  }
  if (t === 'mindmap' && (hasMindmap || !hasAnyMediaRef)) {
    return 'mindmap';
  }
  if ((t === 'image' || t === 'audio' || t === 'video') && (hasAnyMediaRef || !hasMindmap)) {
    return t;
  }
  if (attArr.length > 1) {
    return 'file';
  }
  if (attArr.length === 1) {
    var firstAtt = attArr[0] || {};
    var aMime = String(firstAtt.mimeType || '').toLowerCase();
    var aName = String(firstAtt.fileName || '').toLowerCase();
    if (isDocumentAttachment_(aMime, aName)) return 'file';
  }
  if (isDocumentAttachment_(mime, fname)) {
    return 'file';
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
  var subjectStr = String(body.subject || '').trim();
  var mediaUrl = String(body.mediaUrl || body.driveFileUrl || body.videoLink || '').trim();
  if (mediaUrl.indexOf('data:') === 0) mediaUrl = '';
  var studentCode = String(body.studentCode || body.studentId || '').trim();
  var studentId = String(body.studentId || studentCode || '').trim();
  var ownerTag = studentId || String(body.studentName || '');

  if (body.fileBase64) {
    mediaUrl = saveMediaToDrive_(
      dateNormalized,
      subjectStr,
      ownerTag,
      String(body.fileName || ''),
      String(body.mimeType || ''),
      String(body.fileBase64)
    );
  }

  var mergedAttachments = processFilesToUploadAndMerge_(
    body.attachments !== undefined ? body.attachments : body.attachmentsJson,
    body.filesToUpload,
    'submission',
    dateNormalized,
    subjectStr,
    ownerTag
  );

  var firstAtt = mergedAttachments.length > 0 ? mergedAttachments[0] : null;
  if (!mediaUrl && firstAtt && firstAtt.url) {
    mediaUrl = firstAtt.url;
  }

  var finalFileName = String(body.fileName || (firstAtt ? firstAtt.fileName : '') || '');
  var finalMimeType = String(body.mimeType || (firstAtt ? firstAtt.mimeType : '') || '');
  var finalFileSize = Number(body.fileSize || (firstAtt ? firstAtt.fileSize : 0) || 0);
  var finalFileHash = String(body.fileHash || (firstAtt ? firstAtt.fileHash : '') || '');
  var finalMediaHash = String(body.mediaHash || (firstAtt ? firstAtt.mediaHash : '') || '');
  var finalImgFp = String(body.imageFingerprint || (firstAtt ? firstAtt.imageFingerprint : '') || '');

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
    finalMimeType,
    finalFileName,
    mediaUrl,
    body.videoLink,
    mindmapStr,
    mergedAttachments
  );

  var recordMap = {
    submissionId: submissionId,
    taskId: String(body.taskId || '').trim(),
    date: "'" + dateNormalized,
    subject: subjectStr,
    studentId: studentId,
    studentCode: studentCode,
    studentName: String(body.studentName || '').trim(),
    type: finalType,
    mindmapBranches: mindmapStr,
    mindmapJson: mindmapStr,
    keywords: String(body.keywords || ''),
    attachmentsJson: JSON.stringify(mergedAttachments),
    mediaUrl: mediaUrl,
    driveFileUrl: mediaUrl,
    fileName: finalFileName,
    mimeType: finalMimeType,
    fileSize: finalFileSize,
    fileHash: finalFileHash,
    mediaHash: finalMediaHash,
    imageFingerprint: finalImgFp,
    videoLink: String(body.videoLink || ''),
    durationSec: Number(body.durationSec || 0),
    submittedAt: String(body.submittedAt || new Date().toISOString()),
    reviewStatus: String(body.reviewStatus || 'unreviewed'),
    reviewNote: String(body.reviewNote || ''),
    reviewedBy: String(body.reviewedBy || ''),
    reviewedAt: String(body.reviewedAt || ''),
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
        return { submissionId: submissionId, mediaUrl: mediaUrl, mindmapJson: mindmapStr, attachments: mergedAttachments };
      }
    }
  }

  sheet.appendRow(rowValues);
  return { submissionId: submissionId, mediaUrl: mediaUrl, mindmapJson: mindmapStr, attachments: mergedAttachments };
}

function reviewSubmission_(body) {
  var submissionId = String(body.submissionId || '').trim();
  if (!submissionId) {
    return { ok: false, error: 'Thiếu submissionId để cập nhật kiểm soát bài nộp.' };
  }
  var reviewStatus = String(body.reviewStatus || 'checked').trim();
  var reviewNote = String(body.reviewNote || '').trim();
  var reviewedBy = String(body.reviewedBy || '').trim();
  var reviewedAt = String(body.reviewedAt || new Date().toISOString()).trim();

  var headers = getSubmissionHeaders_();
  var sheet = getOrCreateSheet_(SHEET_SUBMISSIONS, headers);
  var data = sheet.getDataRange().getValues();
  var colHeaders = data[0].map(function (h) { return String(h).trim(); });
  var idCol = colHeaders.indexOf('submissionId');
  var statusCol = colHeaders.indexOf('reviewStatus');
  var noteCol = colHeaders.indexOf('reviewNote');
  var byCol = colHeaders.indexOf('reviewedBy');
  var atCol = colHeaders.indexOf('reviewedAt');

  for (var i = 1; i < data.length; i++) {
    if (idCol >= 0 && String(data[i][idCol]).trim() === submissionId) {
      if (statusCol >= 0) sheet.getRange(i + 1, statusCol + 1).setValue(reviewStatus);
      if (noteCol >= 0) sheet.getRange(i + 1, noteCol + 1).setValue(reviewNote);
      if (byCol >= 0) sheet.getRange(i + 1, byCol + 1).setValue(reviewedBy);
      if (atCol >= 0) sheet.getRange(i + 1, atCol + 1).setValue(reviewedAt);
      return {
        ok: true,
        submissionId: submissionId,
        reviewStatus: reviewStatus,
        reviewNote: reviewNote,
        reviewedBy: reviewedBy,
        reviewedAt: reviewedAt,
      };
    }
  }
  return {
    ok: false,
    submissionId: submissionId,
    reviewStatus: reviewStatus,
    reviewNote: reviewNote,
    reviewedBy: reviewedBy,
    reviewedAt: reviewedAt,
    error: 'Không tìm thấy bài nộp trong trang tính BaiNop: ' + submissionId,
  };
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
    var rawAtt = pickColValue_(obj, objLower, ['attachmentsJson', 'attachments']);
    var attachmentsArr = parseAttachmentsRaw_(rawAtt);
    var firstAttRead = attachmentsArr.length > 0 ? attachmentsArr[0] : null;
    if (!mediaUrlVal && firstAttRead && firstAttRead.url) {
      mediaUrlVal = firstAttRead.url;
    }
    if (!driveFileUrlVal && mediaUrlVal) {
      driveFileUrlVal = mediaUrlVal;
    }
    if (!fileNameVal && firstAttRead && firstAttRead.fileName) {
      fileNameVal = firstAttRead.fileName;
    }
    if (!mimeTypeVal && firstAttRead && firstAttRead.mimeType) {
      mimeTypeVal = firstAttRead.mimeType;
    }

    var rawTypeVal = pickColValue_(obj, objLower, ['type', 'loai', 'format']);

    var finalType = inferSubmissionType_(
      rawTypeVal,
      mimeTypeVal,
      fileNameVal,
      mediaUrlVal || driveFileUrlVal,
      videoLinkVal,
      mindmapStr,
      attachmentsArr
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
      attachments: attachmentsArr,
      mediaUrl: mediaUrlVal || driveFileUrlVal,
      driveFileUrl: driveFileUrlVal,
      fileName: fileNameVal,
      mimeType: mimeTypeVal,
      fileSize: Number(pickColValue_(obj, objLower, ['fileSize']) || (firstAttRead ? firstAttRead.fileSize : 0) || 0),
      fileHash: String(pickColValue_(obj, objLower, ['fileHash']) || (firstAttRead ? firstAttRead.fileHash : '') || ''),
      mediaHash: String(pickColValue_(obj, objLower, ['mediaHash']) || (firstAttRead ? firstAttRead.mediaHash : '') || ''),
      imageFingerprint: String(pickColValue_(obj, objLower, ['imageFingerprint']) || (firstAttRead ? firstAttRead.imageFingerprint : '') || ''),
      videoLink: videoLinkVal,
      durationSec: Number(pickColValue_(obj, objLower, ['durationSec']) || 0),
      submittedAt: submittedAtStr,
      reviewStatus: String(pickColValue_(obj, objLower, ['reviewStatus']) || 'unreviewed'),
      reviewNote: String(pickColValue_(obj, objLower, ['reviewNote']) || ''),
      reviewedBy: String(pickColValue_(obj, objLower, ['reviewedBy']) || ''),
      reviewedAt: String(pickColValue_(obj, objLower, ['reviewedAt']) || ''),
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
    'progressStatus', 'note', 'attachmentsJson', 'recordedBy', 'updatedAt',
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

  var mergedAttachments = processFilesToUploadAndMerge_(
    log.attachments !== undefined ? log.attachments : log.attachmentsJson,
    log.filesToUpload,
    'guide',
    dateNormalized,
    subjectStr,
    'CanBo_TienDo'
  );

  var recordMap = {
    logId: logId,
    date: "'" + dateNormalized,
    subject: subjectStr,
    lessonTitle: lessonTitleVal,
    taughtSection: taughtSectionVal,
    progressStatus: String(log.progressStatus || 'completed'),
    note: noteVal,
    progressNote: noteVal,
    attachmentsJson: JSON.stringify(mergedAttachments),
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
      return { logId: logId, attachments: mergedAttachments };
    }
  }

  sheet.appendRow(rowValues);
  return { logId: logId, attachments: mergedAttachments };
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
      attachments: parseAttachmentsRaw_(obj.attachmentsJson || obj.attachments),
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
