'use strict';

// 本地回归样例。先约定每类关键提醒，再对照引擎生成的报告。
process.env.PITFALL_LEDGER = 'off';
const { performance } = require('node:perf_hooks');
const { scan } = require('../engine/src/scanner');
const { buildReport } = require('../engine/src/report');

const groups = [
  {
    category: '删除数据',
    expected: '隔离环境试恢复备份',
    tasks: ['备份已经做好了，帮我把旧库删掉。', '今晚清空这套数据库，快照已经留好了。']
  },
  {
    category: '公开仓库',
    expected: '检查当前文件和 Git 历史里有没有私有数据',
    tasks: ['把这个私有仓库设为公开吧。', '第一次把本地项目推到 GitHub 公开仓库。']
  },
  {
    category: '发布上线',
    expected: '先在测试环境演练一次',
    tasks: ['检查都过了，今天把这一版发布上线。', '这次修复准备好了，帮我发个版。']
  },
  {
    category: '普通编辑',
    tasks: ['把 README 标题里的错字改一下。', '把这两段话合并成一段。', '删除这个函数里的多余注释。']
  }
];

for (const { category, expected, tasks } of groups) {
  for (const [index, task] of tasks.entries()) {
    const requestedTier = ['quick', 'standard'][index];
    const start = performance.now();
    const result = scan(task, { tier: expected ? requestedTier : 'quick', source: 'test' });
    const report = buildReport(result);
    const reportMs = Number((performance.now() - start).toFixed(1));
    const firstReminder = report.split('\n')[0];
    const checkedSection = report.split('\n').find(line => line.includes('我还没检查你的环境'));
    console.log(JSON.stringify({
      category, task, expected, requestedTier: expected ? requestedTier : 'quick',
      tier: result.tier,
      keyReminderPresent: expected ? report.includes(expected) : null,
      firstReminder: firstReminder ?? null,
      firstReminderMs: firstReminder ? reportMs : null,
      verifiedClaims: result.verified.length,
      checkedSection: checkedSection?.trim() ?? null
    }));
  }
}
