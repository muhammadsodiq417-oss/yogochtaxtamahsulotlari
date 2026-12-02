# Sifat nazorati jurnali (topilgan va tuzatilgan xatolar)

| # | Qayerda | Topildi | Tuzatish | Qayta sinov |
|---|---|---|---|---|
| 1 | Tiplar (forms, loads, audit) | tsc: 8 ta tip xatosi — saqlashda `number | null` qiymatlar | Saqlashdan oldingi tekshiruvdan keyin aniq tip berildi | tsc: 0 xato |
| 2 | Yig‘ish (shriftlar) | Vite shrift paketlarini CSS @import orqali topa olmadi, build yiqildi | Shriftlar JS importiga, paket exports yo‘liga o‘tkazildi | build o‘tdi |
| 3 | Sotuv: to‘lov qatorlari | To‘lov maydonlari yorliq (label) bilan bog‘lanmagan: ekran o‘quvchi va avtomatik test noto‘g‘ri maydonga yozdi (pul izohga tushdi) | Har to‘lov qatori <label> bilan o‘raldi | E2E qayta |
| 4 | Qaytarish formasi | Render paytida setTimeout bilan holat o‘zgartirilgan (cheksiz qayta chizish xavfi) | Narx hisoblash render ichida sof qiymatga aylantirildi | tsc + E2E |
| 5 | Audit: yopilgan kun | Kechagi kun auditini qayta ishga tushirish yopilgan snapshotni bosib ketishi mumkin edi — keyingi o‘zgarish yashirinardi | Yopilgan kun snapshoti qayta yozilmaydi | unit test: closed_changed |
| 6 | Zaxiradan tiklash | Eski zaxira yangi yozuvlarni bosib ketishi mumkin edi | Birlashtirish: bazadagi yozuv yangiroq bo‘lsa saqlanadi | E2E tiklash |
| 7 | Auth (server rejimi) | Egasi ro‘yxatdan o‘tayotganda onAuthStateChanged profil yozilishidan oldin ishlab “Hisob topilmadi” chiqarishi mumkin edi | settingUp bayrog‘i, profil yozilgach qo‘lda davom | kod ko‘rigi |
| 8 | Mahsulot turi ro‘yxati | Kirill harfi aralashgan nom (Gorbыl) | Tuzatildi | ko‘rish |
| 9 | Audit + kassa (E2E topdi) | Boshlang‘ich kassa qoldig‘i kiritilganda u kechagi yopilgan kunga ham qo‘shilib, audit “yopilgan kun o‘zgartirildi” kritik xatosini berdi | Boshlang‘ich qoldiq kiritilgan vaqtidan amal qiladi; qayta o‘zgartirishda ogohlantirish | E2E + unit |
| 10 | Avtomatik audit (E2E topdi) | Ilova bugun o‘rnatilgan bo‘lsa ham kechagi kun “yopilib” bo‘sh snapshot yozildi | Kechagi kun faqat ilova undan oldin ishlatilgan bo‘lsa yopiladi | E2E |
| 11 | Tasdiqlash oynasi (E2E topdi) | Oyna ochilgan zahoti tez yozilgan matn effekt bilan o‘chib ketardi (poyga holati): “Hal qilindi” tugmasi faol bo‘lmay qolardi | Har so‘rov alohida key bilan o‘z holatida ochiladi | E2E |
| 12 | Sinxron holati (test topdi) | Server yozuvni rad etsa ham holat “yashil” (online) ko‘rsatilardi | Rad etilgan yozuv bo‘lsa holat qizil “xato”, soni bilan | sync.test |
| 13 | Excel/CSV eksport (xavfsizlik ko‘rigi) | Mijoz nomi “=…” bilan boshlansa Excel uni formula sifatida bajarishi mumkin edi (CSV injection) | Matn katakchalari =, +, -, @ bilan boshlansa apostrof qo‘shiladi | unit |
| 14 | Umumiy qurilma (xavfsizlik ko‘rigi) | Server rejimida chiqqandan keyin ham ma’lumot nusxasi qurilmada qoladi | “Chiqish va shu qurilmadagi nusxani o‘chirish” (yuborilmagan yozuv bo‘lsa ruxsat bermaydi) | kod ko‘rigi |
| 15 | Yuk devori (skrinshot ko‘rigi) | Doiralar har xil o‘lchamda bo‘lgani uchun qatorlar aralashib, “arrada” belgilari pastki qatorga tushib qolardi | Tartib qator raqami bo‘yicha (yuqoridan pastga) | E2E skrinshot |
| 16 | Arra buyrug‘i (skrinshot ko‘rigi) | Buyruq kartasida xom yog‘och yukning hamma diametri bilan (“26–30 sm”) chiqdi, omborda esa faqat 30 sm qolgan edi | Buyruq berilgan paytdagi qolgan g‘o‘la o‘lchami buyruqqa yoziladi; tanlash ro‘yxatlarida ham faqat qolgan diametrlar | E2E: “26–30” ko‘rinmasligi tekshiriladi |
| 17 | Arra sexi, kompyuter (skrinshot ko‘rigi) | Bitta buyruq kartasi butun ekran eniga cho‘zilib, o‘qish qiyinlashdi | Kartalar 360 px ustunlarga joylanadi | E2E skrinshot |
| 18 | Arra sexi (E2E topdi) | Bo‘sh holatdagi “Buyruq berish” tugmasi oyna ichidagi “Buyruq berish” bilan bir xil nomda edi: ekran o‘quvchi uchun chalkash | Bo‘sh holat tugmasi: “Birinchi buyruqni berish” | E2E |
| 19 | Mahsulot formasi (E2E topdi) | Yangi “Belgisi” maydonining izohida “og‘irligi” so‘zi bor edi: avtomatik test (va foydalanuvchi) og‘irlikni belgi maydoniga yozdi | Izoh “Marka yoki o‘lcham” deb aniqlandi, og‘irlik maydoni yagona | E2E qayta: 70 qadam o‘tdi |
| 20 | Tannarx (dizayn ko‘rigi) | Narxi har xil kirimlar bitta o‘rtacha tannarxga aralashib ketardi: eski arzon qoldiq yangi narxda sotilardi | Partiyalar (lot): 0,5% dan ko‘p farqda alohida, ogohlantirish, partiya narxi, sotuvda alohida qator, FIFO | lots.test (9 ta) + E2E |
| 21 | Sotuv katalogi (skrinshot ko‘rigi) | Kartochkada narx va birlik (“/ m³”) ikki qatorga bo‘linib, qoldiq siqilib qoldi; telefonda bitta ustun juda uzun | Narx va qoldiq bo‘linmaydi, telefonda 2 ustun; yog‘ochda nomdagi o‘lcham takrorlanmaydi | skrinshot |
| 22 | Foizlar (skrinshot ko‘rigi) | Chiqim foizi nuqta bilan (“77.8%”) chiqdi | Hamma joyda vergul (“77,8%”) | skrinshot |
