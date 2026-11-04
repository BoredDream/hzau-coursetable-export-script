(async function () {
  console.log("=== HZAU 周课表导出：启动 ===");

  // ---------- 配置 ----------
  const START_TIMES = {
    1: "08:00", 2: "08:55", 3: "10:00", 4: "10:55",
    5: "14:30", 6: "15:25", 7: "16:30", 8: "17:25",
    9: "19:00", 10: "19:50", 11: "20:40", 12: "21:30"
  };
  const END_TIMES = {
    1: "08:45", 2: "09:40", 3: "10:45", 4: "11:40",
    5: "15:15", 6: "16:10", 7: "17:15", 8: "18:10",
    9: "19:45", 10: "20:35", 11: "21:25", 12: "22:15"
  };
  const MAX_WEEKS = 30;
  const WAIT_MS = 6000;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- 周课表 DOM 访问 ----------
  // 结构: .schedule-week > i.icon-button-left | span 第N周 | span （起 ~ 止） | i.icon-button-right
  //       .schedule-table table > tr[0]=表头(星期一~日), tr[1..12]=第1..12节,
  //       td[0]=节次, td[1..7]=周一~周日, 课程: td > div.course > p(名称) p(地点) p.mt5(教师)
  const weekBar = () => document.querySelector('.schedule-box .schedule-week');
  if (!weekBar()) {
    console.error("❌ 未找到周课表，请确认已切换到【周课表】且页面处于课表所在文档。");
    return;
  }

  const fmt = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  function readWeekInfo() {
    const spans = weekBar().querySelectorAll('span');
    const label = spans[0]?.innerText || '';
    const range = spans[1]?.innerText || '';
    const wm = label.match(/(\d+)/);
    const dm = range.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (!wm || !dm) return null;
    return {
      week: parseInt(wm[1], 10),
      monday: new Date(+dm[1], +dm[2] - 1, +dm[3]), // 本地时间，避免 UTC 偏移
      key: label.trim() + range.trim()
    };
  }

  function parseCurrentWeek(info) {
    const table = document.querySelector('.schedule-box .schedule-table table');
    const records = [];
    if (!table) return records;
    const rows = [...table.querySelectorAll('tr')];
    rows.forEach((tr, rowIdx) => {
      if (rowIdx === 0) return;
      [...tr.children].forEach((td, colIdx) => {
        if (colIdx === 0) return;
        td.querySelectorAll('.course').forEach((div) => {
          const ps = div.querySelectorAll('p');
          const name = (ps[0]?.innerText || '').trim();
          if (!name) return;
          const location = (ps[1]?.innerText || '').trim();
          const teacher = [...div.querySelectorAll('p.mt5')]
            .map((p) => p.innerText.trim()).filter(Boolean).join(' ');

          const startSec = parseInt(tr.children[0].innerText.trim(), 10) || rowIdx;
          const rowH = tr.getBoundingClientRect().height || 40;
          const span = Math.max(1, Math.round((div.getBoundingClientRect().height + 1) / rowH));
          const endSec = Math.min(12, startSec + span - 1);

          const date = new Date(info.monday);
          date.setDate(info.monday.getDate() + (colIdx - 1));

          records.push({
            Subject: name,
            Teacher: teacher,
            Date: fmt(date),
            StartT: START_TIMES[startSec],
            EndT: END_TIMES[endSec],
            Location: location,
            Week: info.week,
            Sections: `${startSec}-${endSec}`
          });
        });
      });
    });
    return records;
  }

  // ---------- 加载判断 ----------
  // 页面是否仍在加载（Element UI 的 loading 遮罩 / 表格缺失）
  const isLoading = () => {
    const mask = document.querySelector('.schedule-box .el-loading-mask, .card-Common_Schedule .el-loading-mask');
    if (mask && getComputedStyle(mask).display !== 'none') return true;
    return !document.querySelector('.schedule-box .schedule-table table tr');
  };
  const tableSig = () =>
    (document.querySelector('.schedule-box .schedule-table table')?.innerText || '') + '|' +
    document.querySelectorAll('.schedule-box .course').length;

  // 等待“指定周”加载完成：周标签 == expectWeek（若给定），无 loading，且表格内容连续稳定
  // 返回 info；超时返回 null
  async function waitLoaded(expectWeek, timeout = 30000) {
    const t0 = Date.now();
    let last = null, stableSince = 0;
    while (Date.now() - t0 < timeout) {
      await sleep(200);
      const info = readWeekInfo();
      if (!info || (expectWeek != null && info.week !== expectWeek) || isLoading()) {
        last = null; stableSince = 0; continue;
      }
      const sig = info.key + tableSig();
      if (sig !== last) { last = sig; stableSince = Date.now(); continue; }
      if (Date.now() - stableSince >= 600) return info; // 稳定 0.6 秒
    }
    return null;
  }

  // 点击一次翻页，并等待标签变化（不等数据，由 waitLoaded 负责）
  async function clickNav(dir) {
    const btn = weekBar()?.querySelector(dir < 0 ? '.icon-button-left' : '.icon-button-right');
    if (!btn) return false;
    btn.click();
    await sleep(dir < 0 ? 120 : 250); // 后退不判断，快速点击
    return true;
  }

  // 导航到指定周：后退不做加载判断（快速连点，最后只核对周数）；前进才逐周等待加载
  async function navigateTo(target, maxSteps = 120) {
    for (let i = 0; i < maxSteps; i++) {
      const cur = readWeekInfo();
      if (!cur) { await sleep(300); continue; }
      if (cur.week === target) return await waitLoaded(target);
      if (cur.week > target) {
        if (!(await clickNav(-1))) return null;
      } else {
        if (!(await waitLoaded(null))) continue;
        if (!(await clickNav(1))) return null;
      }
    }
    return null;
  }

  // ---------- 遍历所有周 ----------
  if (!readWeekInfo()) { console.error("❌ 无法解析当前周数/日期。"); return; }

  console.log("⏪ 正在回到第 1 周…");
  if (!(await navigateTo(1))) { console.error("❌ 无法回到第 1 周，请刷新页面后重试。"); return; }

  const byWeek = new Map();
  let expected = 1, retries = 0;
  while (expected <= MAX_WEEKS) {
    // 1) 等到“第 expected 周”加载完成并稳定
    const info = await waitLoaded(expected);
    if (!info) {
      // 没有周数显示（或一直不是预期周）
      const cur = readWeekInfo();
      if (!cur) { console.log("ℹ️ 周数显示消失，提取结束。"); break; }
      if (cur.week === expected - 1) { console.log('ℹ️ 已无下一周，提取结束。'); break; }
      if (cur.week !== expected && retries++ < 5) {
        // 被卡顿重置/回退 → 纠正回到预期周
        console.warn(`⚠️ 页面停在第${cur.week}周（预期第${expected}周），正在纠正…`);
        await navigateTo(expected);
        continue;
      }
      console.warn(`⚠️ 第${expected}周加载失败，提取结束。`);
      break;
    }
    retries = 0;

    // 2) 提取，并确认提取期间周数没有变化
    const recs = parseCurrentWeek(info);
    const after = readWeekInfo();
    if (!after || after.key !== info.key) { console.warn("⚠️ 提取期间页面发生变化，重试本周。"); continue; }
    byWeek.set(info.week, recs);
    console.log(`✅ 第${info.week}周 (${fmt(info.monday)} 起): ${recs.length} 条`);

    // 3) 翻到下一周；按钮不存在则结束
    if (!(await clickNav(1))) { console.log("ℹ️ 没有下一周按钮，提取结束。"); break; }
    expected++;
  }

  const records = [...byWeek.values()].flat();
  if (!records.length) { console.warn("⚠️ 没有解析到任何课程。"); return; }

  // ---------- 工具函数 ----------
  const esc = (s) => String(s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const csvEsc = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const icsEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;')
    .replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const icsDT = (dateStr, timeStr) => dateStr.replace(/-/g, '') + 'T' + timeStr.replace(':', '') + '00';
  const subjectOf = (r) => (r.Teacher ? `${r.Subject} (${r.Teacher})` : r.Subject);
  const descOf = (r) => `第${r.Week}周 | ${r.Sections}节 | 教师: ${r.Teacher || '未填写'}`;

  function downloadFile(content, fileName, mimeType) {
    const blob = new Blob([content], { type: mimeType + ';charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  // ---------- 预览 ----------
  const container = document.createElement('div');
  container.style = "position:fixed;top:5%;left:5%;width:90%;height:90%;background:white;z-index:99999;overflow:auto;border:3px solid #007131;padding:25px;box-shadow:0 0 20px rgba(0,0,0,0.3);font-family:sans-serif;border-radius:8px;";
  let html = `<h2 style="color:#007131">课表解析成功（共 ${byWeek.size} 周，${records.length} 条记录）</h2>
    <div style="margin-bottom:15px;">
      <button id="dlCSV" style="padding:10px 15px;background:#4CAF50;color:white;border:none;border-radius:4px;cursor:pointer;font-weight:bold;">导出为 CSV (Google日历)</button>
      <button id="dlICS" style="margin-left:10px;padding:10px 15px;background:#2196F3;color:white;border:none;border-radius:4px;cursor:pointer;font-weight:bold;">导出为 ICS (通用格式)</button>
      <button id="closeM" style="margin-left:10px;padding:10px 15px;background:#9e9e9e;color:white;border:none;border-radius:4px;cursor:pointer;">关闭预览</button>
    </div>
    <table border="1" style="width:100%;border-collapse:collapse;font-size:13px;"><tr style="background:#f2f2f2"><th>课程(老师)</th><th>日期</th><th>时间</th><th>地点</th><th>备注</th></tr>`;
  records.forEach((r) => {
    html += `<tr><td style="padding:5px">${esc(subjectOf(r))}</td><td>${r.Date}</td><td>${r.StartT}-${r.EndT}</td><td>${esc(r.Location)}</td><td>${esc(descOf(r))}</td></tr>`;
  });
  html += `</table>`;
  container.innerHTML = html;
  document.body.appendChild(container);

  // ---------- 导出 ----------
  container.querySelector('#dlCSV').onclick = () => {
    let csv = "\ufeffSubject,Start Date,Start Time,End Date,End Time,Location,Description\r\n";
    records.forEach((r) => {
      csv += [subjectOf(r), r.Date, r.StartT, r.Date, r.EndT, r.Location, descOf(r)].map(csvEsc).join(',') + "\r\n";
    });
    downloadFile(csv, "hzau_schedule.csv", "text/csv");
  };

  container.querySelector('#dlICS').onclick = () => {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
    const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//HZAU Schedule Exporter//CN",
      "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-TIMEZONE:Asia/Shanghai"];
    records.forEach((r, i) => {
      L.push("BEGIN:VEVENT",
        `UID:hzau-${r.Date}-${r.StartT.replace(':', '')}-${i}@hzau-schedule`,
        `DTSTAMP:${stamp}`,
        `SUMMARY:${icsEsc(subjectOf(r))}`,
        `DTSTART;TZID=Asia/Shanghai:${icsDT(r.Date, r.StartT)}`,
        `DTEND;TZID=Asia/Shanghai:${icsDT(r.Date, r.EndT)}`,
        `LOCATION:${icsEsc(r.Location)}`,
        `DESCRIPTION:${icsEsc(descOf(r))}`,
        "STATUS:CONFIRMED",
        "BEGIN:VALARM", "TRIGGER:-PT15M", "ACTION:DISPLAY", "DESCRIPTION:Reminder", "END:VALARM",
        "END:VEVENT");
    });
    L.push("END:VCALENDAR");
    downloadFile(L.join("\r\n") + "\r\n", "hzau_schedule.ics", "text/calendar");
  };

  container.querySelector('#closeM').onclick = () => container.remove();
})();
