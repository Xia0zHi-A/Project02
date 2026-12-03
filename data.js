/* 在这里编辑你的照片与相册。src 可以使用 assets/photos 下的本地文件。
   date / location 为详情页的拍摄信息，示例值可按需替换；description 缺省时用 note 作为描述。 */
window.ARCHIVE = {
  artist: 'Xia0zHi',
  about: {
    name: 'Xia0zHi',
    heading: '把路过的日子，\n留在照片里。',
    body: '这里是一处属于 Xia0zHi 的影像空间，收藏经过挑选的城市、远方，以及日常里的光线。\n\n有些照片不需要一个特别的理由。也许是某个角落刚好有光，也许是走着走着，忽然想停下来。\n\n希望以后回来看时，还能想起按下快门前的那一刻。',
    image: 'assets/photos/quiet-04.jpg',
    imageAlt: '阳光照进森林',
    signature: 'Xia0zHi.',
    note: ''
  },
  photos: [
    { id: 'city-01', src: 'assets/photos/city-01.jpg', title: '在楼与楼之间', alt: '夕阳下的城市天际线与林立的高楼', collection: 'city', tags: ['城市', '建筑', '夕阳'], date: '2025-11-08', location: '上海', note: '城市漫游 · 01' },
    { id: 'city-02', src: 'assets/photos/city-02.jpg', title: '抬头的时候', alt: '仰望白色建筑的几何线条', collection: 'city', tags: ['城市', '建筑', '线条'], date: '2025-11-08', location: '上海', note: '城市漫游 · 02' },
    { id: 'city-03', src: 'assets/photos/city-03.jpg', title: '天空的形状', alt: '建筑的立面与天空形成抽象的几何构图', collection: 'city', tags: ['城市', '建筑', '天空'], date: '2025-11-09', location: '上海', note: '城市漫游 · 03' },
    { id: 'city-04', src: 'assets/photos/city-04.jpg', title: '下一条街', alt: '沿着城市街道望向远方的建筑', collection: 'city', tags: ['城市', '街道', '散步'], date: '2025-11-09', location: '上海', note: '城市漫游 · 04' },
    { id: 'away-01', src: 'assets/photos/away-01.jpg', title: '湖边，没有别的事', alt: '群山间静静的湖面与倒映的树木', collection: 'away', tags: ['山海', '山', '湖', '旅行'], date: '2026-04-12', location: '千岛湖', note: '山海之间 · 01' },
    { id: 'away-02', src: 'assets/photos/away-02.jpg', title: '远处还有远处', alt: '在山顶俯瞰湖泊和起伏的群山', collection: 'away', tags: ['山海', '山', '湖', '旅行'], date: '2026-04-13', location: '千岛湖', note: '山海之间 · 02' },
    { id: 'away-03', src: 'assets/photos/away-03.jpg', title: '把时间放慢一点', alt: '开阔的湖泊与山脉映在水中', collection: 'away', tags: ['山海', '山', '湖', '自然'], date: '2026-04-13', location: '千岛湖', note: '山海之间 · 03' },
    { id: 'away-04', src: 'assets/photos/away-04.jpg', title: '山的另一面', alt: '云层下的高山与山峰', collection: 'away', tags: ['山海', '山', '云', '自然'], date: '2026-04-14', location: '千岛湖', note: '山海之间 · 04' },
    { id: 'quiet-01', src: 'assets/photos/quiet-01.jpg', title: '风经过的地方', alt: '柔和日光照在开阔的草地上', collection: 'quiet', tags: ['日常', '光线', '草地', '风'], date: '2026-05-02', location: '杭州', note: '日常光线 · 01' },
    { id: 'quiet-02', src: 'assets/photos/quiet-02.jpg', title: '留一点空白', alt: '田野与乡间道路组成安静的风景', collection: 'quiet', tags: ['日常', '光线', '田野', '道路'], date: '2026-05-03', location: '杭州', note: '日常光线 · 02' },
    { id: 'quiet-03', src: 'assets/photos/quiet-03.jpg', title: '一间安静的小屋', alt: '树木围绕的乡间小屋', collection: 'quiet', tags: ['日常', '光线', '小屋', '树'], date: '2026-05-03', location: '杭州', note: '日常光线 · 03' },
    { id: 'quiet-04', src: 'assets/photos/quiet-04.jpg', title: '光落下来的时候', alt: '阳光穿过森林里高大的树木', collection: 'quiet', tags: ['日常', '光线', '森林', '树'], date: '2026-05-04', location: '杭州', note: '日常光线 · 04' }
  ],
  albums: [
    { id: 'city', title: '经过城市的时候', english: 'CITY NOTES', collection: 'city', cover: 'city-01', featured: true, description: '走过的街道、抬头的瞬间，和城市没有说完的话。', photos: ['city-01', 'city-02', 'city-03', 'city-04'] },
    { id: 'away', title: '去远一点的地方', english: 'SOMEWHERE ELSE', collection: 'away', cover: 'away-01', featured: true, description: '离开熟悉的地方，让山和水替我说几句话。', photos: ['away-01', 'away-02', 'away-03', 'away-04'] },
    { id: 'quiet', title: '日子里的微小光线', english: 'QUIET DAYS', collection: 'quiet', cover: 'quiet-01', featured: true, description: '没有特别的事发生，光线很好，就这样。', photos: ['quiet-01', 'quiet-02', 'quiet-03', 'quiet-04'] },
    { id: 'selected', title: '有些瞬间，想留住', english: 'SELECTED MOMENTS', collection: 'quiet', cover: 'quiet-03', featured: false, description: '从不同相册中选出的一小组照片，放在一起慢慢看。', photos: ['quiet-03', 'away-02', 'city-02', 'quiet-04'] }
  ]
};

// 月引导栏测试相册：12 个月各一册，9 月和 11 月各增加一册；保留原有示例相册。
for (let month = 1; month <= 12; month++) {
  const label = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][month - 1];
  const count = month === 9 || month === 11 ? 2 : 1;
  for (let edition = 1; edition <= count; edition++) {
    window.ARCHIVE.albums.push({
      id: `month-test-${month}-${edition}`, title: `${label} · ${String(edition).padStart(2, '0')}`,
      english: 'MONTH GUIDE TEST', month, test: true, collection: 'quiet', cover: null,
      featured: true, description: '', photos: []
    });
  }
}
