INSERT INTO tb_user (id, account, nickname, role) VALUES
    (1,'visitor-a','街角阿宁','CONSUMER'),
    (2,'visitor-b','小河漫步','CONSUMER'),
    (3,'merchant-a','桥西日咖店员','MERCHANT'),
    (4,'merchant-b','橘灯面包房店员','MERCHANT'),
    (5,'platform-a','街区运营','PLATFORM');

INSERT INTO tb_shop_type VALUES (1,'咖啡'), (2,'烘焙'), (3,'轻食'), (4,'甜品');
INSERT INTO district VALUES (1,'桥西直街'), (2,'小河直街'), (3,'大兜路');

INSERT INTO tb_shop
(id,type_id,district_id,name,address,description,average_cents,longitude,latitude,opens_at,closes_at,photo_index,status)
VALUES
(1,1,1,'桥西日咖','桥西直街 18 号','靠窗有几张小桌，手冲豆单随季节调整。',3200,120.137181,30.319830,'09:00','19:00',0,'PUBLISHED'),
(2,2,2,'橘灯面包房','小河直街 26 号','可颂和海盐面包早上出炉，下午还有第二批。',2600,120.130490,30.310580,'08:00','19:30',1,'PUBLISHED'),
(3,3,3,'河埠轻食','大兜路 32 号','当日蔬菜搭配烤鸡和自制酱汁，午餐时段供应。',4500,120.147550,30.307110,'10:30','20:00',2,'PUBLISHED'),
(4,4,1,'巷口糖水','桥西直街 42 号','炖桃胶和糯米圆子每天限量制作。',2200,120.138305,30.318270,'11:30','22:00',3,'PUBLISHED'),
(5,1,2,'小河慢萃','小河直街 58 号','沿河座位面向水面，提供意式和冷萃。',3600,120.129940,30.311370,'09:30','20:00',4,'PAUSED'),
(6,4,3,'甜岸小馆','大兜路 68 号','当季水果塔和巴斯克按份供应。',3800,120.145670,30.306080,'11:00','21:00',5,'PUBLISHED');

INSERT INTO merchant_shop VALUES (3,1),(4,2);

INSERT INTO tb_voucher
(id,shop_id,title,rules,kind,price_cents,stock,starts_at,ends_at,usable_until)
VALUES
(1,2,'海盐面包到店券','限橘灯面包房到店兑换一份海盐面包，每位用户限领一张。','FREE',0,50,'2025-01-01','2030-01-01','2030-01-08'),
(2,1,'手冲咖啡体验券','限桥西日咖到店使用，包含一杯当日指定手冲，每位用户限购一张。','FLASH',1900,50,'2025-01-01','2030-01-01','2030-01-08'),
(3,1,'手冲豆单试饮券','限桥西日咖到店试饮一款当日豆单。','FREE',0,25,'2025-01-01','2030-01-01','2030-01-08');

INSERT INTO tb_blog (id,shop_id,user_id,title,content) VALUES
(1,1,1,'在桥西坐下来喝一杯','临窗位置能看见巷子里的行人。今天喝的手冲偏明亮，放凉后有一点柑橘香。'),
(2,2,2,'小河直街的第二炉面包','下午路过时刚好遇到第二批海盐面包。外皮薄脆，买一份带去河边正好。');

INSERT INTO shop_review (shop_id,user_id,rating,content,verified) VALUES
(1,2,5,'手冲豆单写得清楚，店员也愿意介绍风味。',FALSE),
(2,1,4,'海盐面包趁热很好吃，下午排队需要几分钟。',FALSE),
(4,2,4,'糖水不会太甜，堂食座位不多。',FALSE);
