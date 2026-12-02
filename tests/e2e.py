"""Brauzerda to‘liq sinov (lokal rejim): sozlash, mahsulot, yuk, arra, sotuv, to‘lov, qaytarish, audit, zaxira, qulf, rollar.
Ishga tushirish: python3 tests/e2e.py [url]"""
import sys, os, re, json, time
from playwright.sync_api import sync_playwright, expect

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173/'
SHOTS = '/tmp/shots'
os.makedirs(SHOTS, exist_ok=True)
errors, results = [], []

def step(name):
    results.append(name)
    print('✓', name, flush=True)

def shot(page, name):
    page.screenshot(path=f'{SHOTS}/{name}.png', full_page=False)

def field(page, label):
    return page.locator('label.field', has_text=label).locator('input, textarea, select').first

def fill_num(page, label, value):
    f = field(page, label)
    f.click(); f.fill(''); f.type(str(value)); f.blur()

def pin(page, digits):
    for d in digits:
        page.locator('.keypad button', has_text=re.compile('^' + d + '$')).click()

def toast_has(page, text):
    expect(page.locator('.toast', has_text=text).last).to_be_visible(timeout=5000)

def unfold(page, fid):
    """Yig‘iladigan bo‘limni ochish (holati qurilmada eslab qolinadi)"""
    f = page.locator(f'section[data-fold="{fid}"]')
    f.wait_for()
    if 'open' not in (f.get_attribute('class') or ''):
        f.locator('.fold-h').first.click()
    expect(f.locator('.fold-b').first).to_be_visible()

FITS_JS = """() => { const W = document.documentElement.clientWidth; const bad = [];
  for (const el of document.querySelectorAll('.main *')) {
    if (el.closest('.tbl-wrap, .hero, .sheet, .scrim')) continue;
    const r = el.getBoundingClientRect(); if (!r.width) continue;
    if (r.right > W + 1 || r.left < -1) bad.push(el.tagName.toLowerCase() + '.' + String(el.className || '').split(' ').join('.') + ' ' + Math.round(r.left) + '..' + Math.round(r.right) + ' «' + (el.textContent || '').trim().slice(0, 40) + '»');
  }
  for (const el of document.querySelectorAll('.fig .b, .figrow .b')) if (el.scrollWidth > el.clientWidth + 1) bad.push('matn sig‘madi: ' + el.textContent);
  return bad.slice(0, 6); }"""
def assert_fits(page, where):
    bad = page.evaluate(FITS_JS)
    assert not bad, f'{where}: ekrandan chiqib ketgan: {bad}'

def sheet_closed(page):
    expect(page.locator('.sheet')).to_have_count(0, timeout=5000)

def run(viewport, tag):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None)
        ctx = b.new_context(viewport=viewport, accept_downloads=True, locale='uz-UZ', timezone_id='Asia/Tashkent', device_scale_factor=1)
        page = ctx.new_page()
        page.on('console', lambda m: errors.append(f'[{tag}] console {m.type}: {m.text}') if m.type == 'error' else None)
        page.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {e}'))
        page.goto(URL)

        # 1. Birinchi sozlash
        expect(page.get_by_text('Birinchi sozlash')).to_be_visible(timeout=10000)
        shot(page, f'{tag}-01-setup')
        field(page, 'Biznes nomi').fill('Farg‘ona Yog‘och')
        field(page, 'Ismingiz').fill('Abdulla Karimov')
        field(page, 'Login').fill('abdulla')
        page.locator('#p1').fill('qattiq-parol-1')
        page.locator('#p2').fill('boshqa-parol')
        fill_num(page, 'dollar kursi', '12 790')
        page.get_by_role('button', name='Boshlash').click()
        expect(page.get_by_text('Parollar bir xil emas')).to_be_visible()
        page.locator('#p2').fill('qattiq-parol-1')
        page.get_by_role('button', name='Boshlash').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible(timeout=10000)
        pin(page, '1234'); pin(page, '1235')
        expect(page.get_by_text('PINlar bir xil emas')).to_be_visible()
        pin(page, '1234'); pin(page, '1234')
        expect(page.get_by_role('heading', name=re.compile('Omborda|Yuk devori|Bugun'))).to_be_visible(timeout=10000)
        step(f'{tag}: birinchi sozlash, parol tekshiruvi, PIN')
        shot(page, f'{tag}-02-home-empty')

        # 2. Mahsulotlar bo‘limi: yog‘och mahsulotlari
        page.goto(URL + '#/products')
        expect(page.get_by_text('Hali mahsulot yo‘q')).to_be_visible()
        page.get_by_role('button', name='Mahsulot', exact=True).click()
        fill_num(page, 'Sotuv narxi', '3 950 000')
        expect(page.locator('.sheet .seg button.on', has_text='1 metr')).to_be_visible()   # arrachi haqi odatda 1 metr uchun
        fill_num(page, 'Arrachi haqi', '250')   # 1 metr uchun 250 so‘m → 6 m taxta 1 500 so‘m
        expect(page.locator('.sheet').get_by_text('15 000 so‘m')).to_be_visible()   # 10 dona = 60 m × 250
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        page.get_by_role('button', name='Mahsulot', exact=True).click()
        page.locator('.sheet .seg button', has_text='Brus').click()
        fill_num(page, 'Qalinligi', '100'); fill_num(page, 'Eni', '100'); fill_num(page, 'Uzunligi', '6000')
        fill_num(page, 'Sotuv narxi', '4 100 000')
        page.get_by_role('button', name='Saqlash').click()
        sheet_closed(page)
        expect(page.get_by_text('Taxta 25×150×6000')).to_be_visible()
        expect(page.get_by_text('Brus 100×100×6000')).to_be_visible()
        expect(page.get_by_text('arrachiga 250 so‘m / 1 metr')).to_be_visible()
        expect(page.get_by_text('arrachi haqi belgilanmagan')).to_be_visible()   # brus
        shot(page, f'{tag}-02b-products')
        page.locator('td', has_text='Taxta 25×150×6000').click()
        expect(page.locator('.fig', has_text='Sotuv narxi').locator('.b')).to_have_text(re.compile(r'3\s950\s000'))
        page.goto(URL + '#/settings')
        step(f'{tag}: mahsulotlar bo‘limida qo‘shildi (o‘lcham bo‘yicha hajm)')

        # 3. Kassa boshlang‘ich qoldiq
        page.get_by_role('button', name='Kassa va soliq').click()
        fill_num(page, 'Naqd, so‘m', '5 000 000'); fill_num(page, 'Naqd, $', '1000')
        page.get_by_role('button', name='Saqlash', exact=True).click()
        toast_has(page, 'Saqlandi')
        step(f'{tag}: kassa boshlang‘ich qoldiqlari')

        # 4. Hodim
        page.goto(URL + '#/staff')
        page.get_by_role('button', name=re.compile('^Hodim$')).click()
        field(page, 'Ismi').fill('Dilshod')
        expect(page.locator('.sheet .seg button.on', has_text='Mahsulot turiga qarab')).to_be_visible()
        expect(page.locator('.sheet .alert', has_text='arrachi haqi mahsulotning o‘zida')).to_be_visible()
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Hodim saqlandi')
        step(f'{tag}: ishbay hodim (mahsulot turiga qarab)')

        # 5. Yuk qabul: 10 × 26 sm (tugma bilan), 2 × 30 sm (kiritish bilan)
        page.goto(URL + '#/loads/new')
        sup = page.locator('label.field', has_text='Ta’minotchi').locator('input')
        sup.fill('Ural Taiga MChJ')
        page.get_by_role('button', name=re.compile('Yangi ta’minotchi')).click()
        field(page, 'Mashina raqami').fill('40 123 abc')
        page.locator('.seg button', has_text='Dumaloq (GOST)').click()
        for _ in range(10): page.locator('button', has_text=re.compile(r'^26')).first.click()
        fill_num(page, 'Diametr', '30')
        page.locator('.stepper').first.locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Qo‘shish', exact=True).click()
        expect(page.locator('tfoot').get_by_text('4,940 m³')).to_be_visible()
        fill_num(page, '1 m³ narxi', '128')
        fill_num(page, 'Hozir to‘landi', '200')
        shot(page, f'{tag}-03-load-new')
        page.get_by_role('button', name='Yukni qabul qilish').click()
        toast_has(page, 'Yuk qabul qilindi')
        expect(page.get_by_text('$632,32').first).to_be_visible()
        step(f'{tag}: yuk qabul (GOST 2708: 4,94 m³ × $128 = $632,32)')

        # takroriy yuk ogohlantirishi
        page.goto(URL + '#/loads/new')
        page.locator('label.field', has_text='Ta’minotchi').locator('input').fill('Ural')
        page.locator('.panel .li', has_text='Ural Taiga MChJ').click()
        page.locator('.seg button', has_text='Dumaloq (GOST)').click()
        for _ in range(10): page.locator('button', has_text=re.compile(r'^26')).first.click()
        fill_num(page, 'Diametr', '30'); page.locator('.stepper').first.locator('button[aria-label="Ko‘paytirish"]').click(); page.get_by_role('button', name='Qo‘shish', exact=True).click()
        fill_num(page, '1 m³ narxi', '128')
        # yog‘och turi ro‘yxatda yo‘q: qo‘lda yoziladi
        page.locator('.seg button', has_text='+ Qo‘lda yozish').click()
        page.get_by_role('button', name='Yukni qabul qilish').click()
        toast_has(page, 'Yog‘och turi nomini yozing')
        field(page, 'Yog‘och turi nomi').fill('Listvennitsa')
        page.get_by_role('button', name='Yukni qabul qilish').click()
        expect(page.get_by_text('Takroriy yuk?')).to_be_visible()
        page.get_by_role('button', name='Bekor qilish').last.click()
        step(f'{tag}: takroriy yuk ushlandi; yog‘och turi qo‘lda yozildi (bo‘sh bo‘lsa saqlanmaydi)')

        # 5b. O‘lcham bo‘yicha (standart usul): 6 m × 20 × 15 sm × 40 = 7,2 m³; + 4 m × 15 × 15 sm × 10 = 0,9 m³
        page.goto(URL + '#/settings'); page.goto(URL + '#/loads/new')
        expect(page.locator('.seg button[aria-pressed="true"], .seg button.on', has_text='O‘lcham bo‘yicha').first).to_be_visible()
        fill_num(page, 'Eni', '20'); fill_num(page, 'Qalinligi', '15')
        page.locator('label.field', has_text='Soni').locator('input').fill('40')
        expect(page.get_by_text('kiritilmoqda')).to_be_visible()
        expect(page.locator('tfoot').get_by_text('7,200 m³')).to_be_visible()
        page.get_by_role('button', name='Qo‘shish', exact=True).click()
        fill_num(page, 'Uzunlik', '4'); fill_num(page, 'Eni', '15'); fill_num(page, 'Qalinligi', '15')
        page.locator('label.field', has_text='Soni').locator('input').fill('10')
        expect(page.locator('tfoot').get_by_text('8,100 m³')).to_be_visible()
        expect(page.locator('.panel').get_by_text('50 dona yog‘och')).to_be_visible()
        shot(page, f'{tag}-03b-load-size')
        step(f'{tag}: o‘lcham bo‘yicha hajm (7,2 + 0,9 = 8,1 m³, 50 dona)')

        # 6. Arraga berish: 10 × 26
        page.goto(URL + '#/saw')
        expect(page.get_by_role('heading', name='Mahsulotlar va arrachi haqi')).to_have_count(0)   # arra sexidan ajratilgan
        page.get_by_role('button', name='Yog‘ochni arraga berish').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        row26 = page.locator('.sheet .row', has_text='26 sm')
        for _ in range(10): row26.locator('button[aria-label="Ko‘paytirish"]').click()
        expect(page.locator('.sheet').get_by_text('3,90 m³')).to_be_visible()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi')
        step(f'{tag}: arraga berish (3,90 m³)')

        # 7. Tayyor mahsulot: 100 dona taxta, partiya tugadi
        page.get_by_role('button', name='Tayyor kiritish').first.click()
        st = page.locator('.sheet .stepper input')
        st.fill('100')
        page.locator('.sheet label.check').click()
        shot(page, f'{tag}-04-output')
        expect(page.locator('.sheet').get_by_text('150 000 so‘m')).to_be_visible()   # 100 × 1 500
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Ish haqi: 150 000')
        expect(page.get_by_text(re.compile('Yakunlangan partiyalar'))).to_be_visible()
        unfold(page, 'saw-done')
        expect(page.get_by_text(re.compile(r'1 dona yog‘ochdan: 10 dona Taxta'))).to_be_visible()
        step(f'{tag}: tayyor mahsulot 100 dona, partiya yakunlandi')
        # ortiqcha chiqim bloklanishi
        page.get_by_role('button', name='Yog‘ochni arraga berish').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        page.locator('.sheet .row', has_text='30 sm').locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi')
        page.get_by_role('button', name='Tayyor kiritish').first.click()
        page.locator('.sheet select').nth(1).select_option(label='Brus 100×100×6000')
        page.locator('.sheet .stepper input').fill('20')
        expect(page.locator('.sheet .alert', has_text='oshib ketdi')).to_be_visible()
        expect(page.locator('.sheet .alert.warn', has_text='arrachi haqi belgilanmagan')).to_be_visible()
        page.locator('.sheet .stepper input').fill('5')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi')
        step(f'{tag}: yog‘ochdan ko‘p mahsulot kiritish bloklandi')
        shot(page, f'{tag}-05-saw')

        # 7b. Andoza: 1 m³ xom yog‘ochdan 0,4 m³ taxta + 0,2 m³ brus
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Stanok va standart').click()
        page.get_by_role('button', name='Andoza', exact=True).click()
        lines = page.locator('.sheet .line-ed')
        expect(lines).to_have_count(2)
        lines.nth(0).locator('select').select_option(label='Taxta 25×150×6000')
        lines.nth(0).locator('input.inp').fill('0,4')
        lines.nth(1).locator('select').select_option(label='Brus 100×100×6000')
        lines.nth(1).locator('.seg button', has_text='metr').click()
        lines.nth(1).locator('input.inp').fill('20')   # 20 metr brus = 0,2 m³
        expect(page.locator('.sheet').get_by_text(re.compile(r'0,600\s*m³ \(60%\)'))).to_be_visible()
        shot(page, f'{tag}-05b-recipe')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Andoza saqlandi'); sheet_closed(page)
        expect(page.get_by_text(re.compile('1 m³ dan: Taxta'))).to_be_visible()
        step(f'{tag}: andoza (1 m³ dan 0,4 m³ taxta + 20 metr brus = 60%)')

        # 7c. Buyruq: qolgan 30 sm g‘o‘ladan (0,52 m³) andoza bo‘yicha → taxta 9 dona, brus 2 dona
        page.goto(URL + '#/saw')
        page.get_by_role('button', name='Arrachiga buyruq').click()
        page.locator('.sheet button', has_text='Dilshod').click()
        expect(page.locator('.sheet .line-ed')).to_have_count(2)
        expect(page.locator('.sheet').get_by_text(re.compile(r'^= 9 dona'))).to_be_visible()
        expect(page.locator('.sheet').get_by_text(re.compile(r'^= 2 dona'))).to_be_visible()
        shot(page, f'{tag}-05c-order')
        page.get_by_role('button', name='Buyruq berish', exact=True).click()
        toast_has(page, 'Buyruq berildi'); sheet_closed(page)
        card = page.locator('article.order')
        expect(card.get_by_text(re.compile(r'30\s*sm'))).to_be_visible()
        expect(card.get_by_text(re.compile('26–30'))).to_have_count(0)  # faqat qolgan 30 sm ko‘rsatiladi
        expect(card.get_by_text('0 / 9 dona')).to_be_visible()
        expect(card.get_by_text('0 / 2 dona')).to_be_visible()
        step(f'{tag}: arrachiga buyruq (0,52 m³ → taxta 9 dona, brus 2 dona)')

        # 7d. Arrachi buyruq bo‘yicha g‘o‘la beradi va mahsulot kiritadi
        card.get_by_role('button', name='Yog‘och berish').click()
        expect(page.locator('.sheet .io-in')).to_be_visible()
        page.locator('.sheet .row', has_text='30 sm').locator('button[aria-label="Ko‘paytirish"]').click()
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi'); sheet_closed(page)
        expect(card).to_contain_text('Berildi: 1 / 1 dona')   # buyruq donada
        card.get_by_role('button', name='Mahsulot kiritish').click()
        expect(page.locator('.sheet .plan-pick button')).to_have_count(2)
        page.locator('.sheet .stepper input').fill('9')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi: Taxta'); sheet_closed(page)
        card.get_by_role('button', name='Mahsulot kiritish').click()
        page.locator('.sheet .plan-pick button', has_text='Brus').click()
        expect(page.locator('.sheet div.small', has_text=re.compile(r'Buyruq: 2 dona, chiqdi 0, qoldi 2'))).to_be_visible()
        page.locator('.sheet .stepper input').fill('2')
        page.get_by_role('button', name='Kiritish', exact=True).click()
        toast_has(page, 'Kiritildi: Brus'); sheet_closed(page)
        expect(card.locator('.chip.ok', has_text='Bajarildi')).to_be_visible()
        expect(page.locator('section[data-fold="saw-flow"] .fold-h')).to_contain_text('kirdi')   # yopiq holatda ham xulosa
        unfold(page, 'saw-flow')
        expect(page.locator('.flow-in').get_by_text(re.compile(r'6\s*m,\s*30\s*sm'))).to_be_visible()
        expect(page.locator('.flow-out td', has_text='Brus 100×100×6000')).to_be_visible()
        shot(page, f'{tag}-05d-saw-orders')
        page.locator('.flow-in').scroll_into_view_if_needed(); time.sleep(0.3)
        shot(page, f'{tag}-05e-saw-flow')
        step(f'{tag}: buyruq bajarildi; kirdi/chiqdi jadvali (o‘lcham va mahsulot nomi)')

        # 8. Sotuv: yangi mijoz, 40 dona taxta, 2 000 000 naqd, qolgani nasiya
        page.goto(URL + '#/sales/new')
        page.locator('label.field', has_text='Mijoz').locator('input').fill('Akmal Qurilish')
        page.get_by_role('button', name=re.compile('Yangi mijoz')).click()
        expect(page.get_by_text('Yuqoridagi katalogdan mahsulot tanlang')).to_be_visible()
        page.locator('.cat-tile', has_text='Taxta 25×150×6000').click()
        expect(page.locator('.cat-tile.on', has_text='Taxta 25×150×6000')).to_be_visible()
        page.locator('label.field', has_text='Miqdor').locator('input').first.fill('140')
        expect(page.get_by_text(re.compile('Omborda yetarli emas'))).to_be_visible()
        page.locator('label.field', has_text='Miqdor').locator('input').first.fill('40')
        expect(page.locator('.inp', has_text='3 555 000 so‘m').first).to_be_visible()
        fill_num(page, 'Naqd', '2 000 000')
        shot(page, f'{tag}-06-sale-new')
        page.get_by_role('button', name='Sotuvni yakunlash').click()
        toast_has(page, 'Sotuv saqlandi')
        expect(page.get_by_text('1 555 000 so‘m').first).to_be_visible()
        step(f'{tag}: sotuv 3 555 000, nasiya 1 555 000, ombor yetmasa bloklanadi')
        sale_url = page.url

        # 9. Qaytarish 4 dona
        page.get_by_role('button', name=re.compile('Qaytarish')).click()
        page.locator('.stepper button[aria-label="Ko‘paytirish"]').first.click(click_count=4)
        page.get_by_role('button', name='Qaytarishni saqlash').click()
        toast_has(page, 'Qaytarish saqlandi')
        step(f'{tag}: qaytarish (vozvrat) 4 dona')

        # 10. Mijoz to‘lovi
        page.goto(URL + '#/debts')
        page.locator('.li', has_text='Akmal Qurilish').click()
        expect(page.get_by_text('1 199 500 so‘m').first).to_be_visible()  # 1 555 000 − 355 500
        page.get_by_role('button', name='To‘lov qabul qilish').click()
        fill_num(page, 'Summa', '199 500')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'To‘lov saqlandi')
        expect(page.locator('.fig .b', has_text='1 000 000 so‘m')).to_be_visible()
        step(f'{tag}: mijoz qarzi va to‘lov (1 000 000 qoldi), akt sverka')
        shot(page, f'{tag}-07-client')

        # 11. Harajat
        page.goto(URL + '#/expenses')
        page.get_by_role('button', name=re.compile('^Harajat$')).click()
        fill_num(page, 'Summa', '450 000')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Harajat yozildi')
        step(f'{tag}: harajat')

        # 12. Kurs o‘zgarishi (kurs faqat Sozlamalarda, tepada yo‘q)
        expect(page.locator('.top .rate-chip')).to_have_count(0)
        expect(page.locator('.top', has_text='Lokal rejim')).to_have_count(0)
        page.goto(URL + '#/settings')
        page.locator('.rate-line button', has_text='O‘zgartirish').click()
        fill_num(page, '1 $ necha so‘m', '12 805')
        page.get_by_role('button', name='Saqlash', exact=True).click()
        toast_has(page, 'Kurs saqlandi')
        step(f'{tag}: kurs qo‘lda o‘zgartirildi')

        # 13. Bosh panel va ombor
        page.goto(URL + '#/home')
        expect(page.locator('.hero .h1')).to_be_visible()
        time.sleep(0.8)
        shot(page, f'{tag}-08-home')
        page.goto(URL + '#/stock')
        expect(page.locator('td', has_text='Taxta 25×150×6000')).to_be_visible()
        page.locator('.seg button', has_text='dona').first.click()
        expect(page.locator('td b', has_text='73 dona')).to_be_visible()  # 100 + 9 (buyruq) − 40 + 4
        page.locator('td', has_text='Taxta 25×150×6000').click()
        expect(page.locator('.fig .b', has_text='73')).to_be_visible()
        step(f'{tag}: ombor qoldig‘i 73 dona va harakat tarixi')
        shot(page, f'{tag}-09-stock')

        # 14. Audit
        page.goto(URL + '#/audit')
        page.get_by_role('button', name='Hozir tekshirish').click()
        time.sleep(0.8)
        shot(page, f'{tag}-10-audit')
        body = page.inner_text('main')
        assert 'Kritik nomuvofiqlik bor' not in body, 'kutilmagan kritik nomuvofiqlik: ' + body[:1500]
        step(f'{tag}: audit: kritik nomuvofiqlik yo‘q')
        # kassa sanog‘i farqi → nomuvofiqlik
        page.get_by_role('button', name='Kassani sanash').click()
        fill_num(page, 'Haqiqatda sanaldi', '1')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'nomuvofiqlik')
        expect(page.get_by_text('Kassa sanog‘ida farq').first).to_be_visible()
        step(f'{tag}: kassa sanog‘idagi farq nomuvofiqlik sifatida yozildi')
        page.get_by_role('button', name='Hal qilindi deb belgilash').first.click()
        page.locator('.sheet input').fill('Sinov: sanoq xato kiritildi')
        page.get_by_role('button', name='Hal qilindi', exact=True).click()
        step(f'{tag}: nomuvofiqlik izoh bilan yopildi')

        # 15. Zaxira: yuklab olish va tiklash sinovi
        with page.expect_download() as dl:
            page.get_by_role('button', name='Zaxirani yuklab olish').click()
        path = dl.value.path()
        data = json.load(open(path))
        assert data['app'] == 'yogoch-hisob' and len(data['data']['sales']) == 1
        page.locator('input[type=file]').set_input_files(path)
        expect(page.get_by_text('Zaxiradan tiklash')).to_be_visible()
        page.get_by_role('button', name='Tiklash').click()
        toast_has(page, 'Tiklandi')
        # buzilgan fayl rad etiladi
        data['data']['sales'][0]['total'] = 1
        bad = '/tmp/bad-backup.json'; json.dump(data, open(bad, 'w'))
        page.locator('input[type=file]').set_input_files(bad)
        expect(page.locator('.alert', has_text='Nazorat summasi')).to_be_visible()
        step(f'{tag}: zaxira (SHA-256), tiklash, buzilgan fayl rad etildi')

        # 16. Hisobotlar: Excel va CSV
        page.goto(URL + '#/reports')
        for k in ['Ishlab chiqarish', 'Savdo', 'Foyda va kassa', 'Qarzlar', 'Ombor', 'Ish haqi']:
            page.locator('.seg button', has_text=k).first.click()
            expect(page.locator('main h2').first).to_be_visible()
        page.locator('.seg button', has_text='Ishlab chiqarish').first.click()
        expect(page.get_by_role('heading', name=re.compile('Yuk bo‘yicha: kirdi'))).to_be_visible()
        page.locator('.seg button', has_text='Kunlik').first.click()
        daily = page.locator('section.daily')
        expect(daily.get_by_text(re.compile(r'Arraga berildi: 12 dona yog‘och'))).to_be_visible()
        expect(daily.get_by_text(re.compile(r'Dilshod: 163\s500'))).to_be_visible()
        daily.get_by_role('button', name='Eshitish').click()
        expect(daily.get_by_role('button', name='To‘xtatish')).to_be_visible()
        daily.get_by_role('button', name='To‘xtatish').click()
        shot(page, f'{tag}-11b-daily')
        page.locator('.seg button', has_text='Ishlab chiqarish').first.click()
        page.locator('.seg button', has_text='Shu oy').first.click()
        with page.expect_download() as dl:
            page.get_by_role('button', name='Excel').click()
        assert dl.value.suggested_filename.endswith('.xlsx')
        with page.expect_download() as dl2:
            page.get_by_role('button', name='CSV').click()
        assert dl2.value.suggested_filename.endswith('.csv')
        page.locator('.seg button', has_text='Foyda va kassa').first.click()
        shot(page, f'{tag}-11-reports')
        step(f'{tag}: 6 xil hisobot, Excel va CSV fayl')

        # 17. Jurnal: tahrirda oldingi/yangi qiymat
        page.goto(URL + '#/journal')
        expect(page.get_by_text(re.compile('Sotuv: Akmal Qurilish')).first).to_be_visible()
        expect(page.get_by_text(re.compile('Kurs o‘zgardi')).first).to_be_visible()
        step(f'{tag}: amallar jurnali')

        # 18. Sotuvni bekor qilish (sabab bilan) — qaytarish bor bo‘lsa bloklanadi
        page.goto(sale_url)
        page.get_by_role('button', name='Sotuvni bekor qilish').click()
        toast_has(page, 'qaytarish bor')
        step(f'{tag}: bog‘liq yozuvi bor sotuvni bekor qilish bloklandi')

        # 18b. Qurilish mollari: tovar (qop), kirim, sotuv, kam qoldi, admin panel, savdo tahlili
        page.goto(URL + '#/products')
        expect(page.get_by_role('button', name='Tovar', exact=True)).to_have_count(0)   # bitta "Mahsulot" tugmasi, turi oynada tanlanadi
        page.get_by_role('button', name='Mahsulot', exact=True).click()
        page.locator('.sheet .seg button', has_text='Qurilish mollari (tovar)').click()
        expect(page.locator('.sheet .sheet-h', has_text='Yangi tovar')).to_be_visible()
        expect(page.locator('.sheet label.field', has_text='Kategoriya').locator('button.inp')).to_have_text(re.compile('Qurilish'))   # kategoriya ham almashdi
        field(page, 'Nomi').fill('Sement M400')
        field(page, 'O‘lchov birligi').select_option('qop')
        fill_num(page, 'Sotuv narxi', '65 000'); fill_num(page, 'Kirim narxi', '55 000')
        fill_num(page, 'og‘irligi', '50'); fill_num(page, 'Kam qolish chegarasi', '5')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        expect(page.get_by_role('heading', name='Qurilish mollari')).to_be_visible()
        expect(page.get_by_text('Qurilish mollari, birligi: qop, 1 qop = 50 kg')).to_be_visible()
        # Ta’minot bo‘limi: yangi kirim sahifasidan yana bir tovar qo‘shiladi va o‘zi tanlanadi
        page.goto(URL + '#/supply')
        expect(page.get_by_text('Bu davrda tovar kirimi yo‘q')).to_be_visible()
        page.locator('button:visible', has_text='Tovar kirimi').first.click()
        page.locator('label.field', has_text='Ta’minotchi').locator('input').fill('Qurilish Savdo')
        page.get_by_role('button', name=re.compile('Yangi ta’minotchi')).click()
        page.get_by_role('button', name='Yangi tovar qo‘shish').click()
        field(page, 'Nomi').fill('Mix 100 mm')
        field(page, 'O‘lchov birligi').select_option('kg')
        fill_num(page, 'Sotuv narxi', '20 000'); page.locator('.sheet label.field', has_text='Kirim narxi').locator('input').fill('15 000')
        page.locator('.sheet').get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        expect(page.locator('.line-ed select').first).to_have_value(re.compile('.+'))
        expect(page.locator('.line-ed select option:checked').first).to_have_text(re.compile('^Mix 100 mm'))
        fill_num(page, 'Miqdor', '12,5')
        expect(page.get_by_text('187 500 so‘m').first).to_be_visible()                 # 12,5 kg × 15 000
        page.get_by_role('button', name='Yana mahsulot').click()
        page.locator('.line-ed select').nth(1).select_option(label='Sement M400 · Qurilish mollari (qoldiq 0\u00a0qop)')
        page.locator('.line-ed').nth(1).locator('label.field', has_text='Miqdor').locator('input').fill('20')
        expect(page.locator('.big', has_text='1 287 500')).to_be_visible()                # 187 500 + 20 × 55 000
        fill_num(page, 'Hozir to‘landi', '1 000 000')
        shot(page, f'{tag}-10a-supply-new')
        expect(page.locator('.kv', has_text='Ta’minotchiga qarz').get_by_text('287 500 so‘m')).to_be_visible()
        page.get_by_role('button', name='Kirimni saqlash').click()
        toast_has(page, 'Kirim saqlandi')
        expect(page.locator('.top b', has_text='Qurilish Savdo')).to_be_visible()          # kirim sahifasi
        expect(page.locator('td', has_text='12,5 kg')).to_be_visible()
        page.get_by_role('button', name=re.compile(r'Ta’minotchi \(akt sverka\)')).click()
        expect(page.get_by_role('heading', name='Shu ta’minotchidan olingan mahsulotlar')).to_be_visible()
        expect(page.locator('td', has_text='Sement M400').first).to_be_visible()
        expect(page.locator('.fig .b', has_text='287 500')).to_be_visible()                 # bizning qarzimiz
        shot(page, f'{tag}-10a2-supplier')
        page.goto(URL + '#/products'); shot(page, f'{tag}-10a3-products-all')
        page.goto(URL + '#/stock')
        expect(page.locator('td b', has_text='20 qop')).to_be_visible()
        page.goto(URL + '#/sales/new')
        page.locator('.cat-tile', has_text='Sement M400').click()
        fill_num(page, 'Miqdor', '16')
        expect(page.get_by_text('Sotuvdan keyin kam qoladi: Sement M400 (4 qop)')).to_be_visible()
        expect(page.get_by_text('800 kg').first).to_be_visible()                                 # 16 × 50 kg
        fill_num(page, 'Naqd', '1 040 000')
        expect(page.locator('.big', has_text='1 040 000')).to_be_visible()
        shot(page, f'{tag}-10b-goods-sale')
        page.get_by_role('button', name='Sotuvni yakunlash').click()
        toast_has(page, 'Sotuv saqlandi')
        page.goto(URL + '#/stock')
        expect(page.locator('.alert', has_text='Kam qolgan')).to_be_visible()
        expect(page.locator('.alert', has_text='Sement M400: 4 qop')).to_be_visible()
        page.goto(URL + '#/home')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        expect(page.locator('section[data-fold="home-control"] .fold-h')).to_contain_text('sof foyda')   # yopiq holatda ham asosiysi ko‘rinadi
        unfold(page, 'home-control')
        expect(page.locator('button.alert', has_text='Kam qolgan: Sement M400 (4 qop)')).to_be_visible()
        assert page.locator('nav a, nav button', has_text='Admin panel').count() == 0
        shot(page, f'{tag}-10c-home-control')
        page.goto(URL + '#/reports')
        page.locator('.seg button', has_text='Savdo tahlili').first.click()
        expect(page.get_by_role('heading', name='Eng ko‘p sotilgan')).to_be_visible()
        expect(page.get_by_role('heading', name='Mahsulotlar: qaysi qanday sotilmoqda')).to_be_visible()
        expect(page.locator('td', has_text='Sement M400').first).to_be_visible()
        shot(page, f'{tag}-10d-analysis')
        step(f'{tag}: mahsulotlar, ta’minot va ta’minotchi bo‘limlari; tovar (qop, kg): kirim, sotuv, og‘irlik, kam qoldi (Bosh panelda), tahlil')

        # 19. Foydalanuvchi va rol
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.get_by_role('button', name=re.compile('^Foydalanuvchi$')).click()
        field(page, 'Ismi').fill('Nodira')
        field(page, 'Login').fill('nodira')
        page.locator('.sheet input[type=password]').fill('sotuvchi-123')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Saqlandi')
        step(f'{tag}: sotuvchi foydalanuvchi ochildi')

        # 20. Qulf va PIN
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        page.goto(URL + '#/home')
        page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        page.get_by_role('button', name='Ilovani qulflash').click()
        expect(page.get_by_text('PINni kiriting')).to_be_visible()
        pin(page, '0000')
        expect(page.get_by_text('PIN noto‘g‘ri')).to_be_visible()
        pin(page, '1234')
        expect(page.locator('.top')).to_be_visible()
        step(f'{tag}: qulf, noto‘g‘ri PIN, ochish')

        # 21. Chiqish, noto‘g‘ri parol, sotuvchi bilan kirish (qurilma tasdig‘i)
        page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('nodira'); page.locator('#pass').fill('xato-parol')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text(re.compile('Yana 4 ta urinish'))).to_be_visible()
        page.locator('#pass').fill('sotuvchi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('hali tasdiqlanmagan')).to_be_visible()
        step(f'{tag}: noto‘g‘ri parol cheklovi, yangi qurilma tasdig‘i so‘raldi')
        page.get_by_role('button', name='Boshqa login bilan kirish').click()
        page.locator('#login').fill('abdulla'); page.locator('#pass').fill('qattiq-parol-1')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible()
        pin(page, '1234'); pin(page, '1234')
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.locator('.li', has_text='Nodira').first.wait_for()
        page.get_by_role('button', name='Tasdiqlash').first.click()
        page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('nodira'); page.locator('#pass').fill('sotuvchi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible()
        pin(page, '5678'); pin(page, '5678')
        page.goto(URL + '#/reports')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        page.goto(URL + '#/loads')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        page.goto(URL + '#/sales')
        expect(page.locator('.top b', has_text='Sotuv')).to_be_visible()
        page.goto(URL + '#/home'); time.sleep(0.5)
        assert 'Ta’minotchiga qarzimiz' not in page.inner_text('main')
        expect(page.get_by_role('heading', name=re.compile('Mening savdom'))).to_be_visible()
        page.goto(URL + '#/home'); time.sleep(0.3)
        shot(page, f'{tag}-12-seller')
        main_txt = page.inner_text('main')
        assert not re.search(r'\bfoyda\b', main_txt.lower()) and 'Tannarx' not in main_txt and 'Yukdan oldim' not in main_txt
        page.goto(URL + '#/products'); time.sleep(0.3)
        assert 'Tannarx' not in page.inner_text('main')
        step(f'{tag}: sotuvchi roli: hisobot va yuk bo‘limi yopiq, moliya, foyda va tannarx ko‘rinmaydi')
        page.goto(URL + '#/sales/new')
        page.locator('.cat-tile', has_text='Sement M400').click()
        fill_num(page, 'Miqdor', '1')
        expect(page.get_by_text('Narxni faqat tushirish mumkin, tannarxdan pastga emas.')).to_be_visible()
        fill_num(page, 'Narx, 1 qop', '70 000')
        expect(page.get_by_text(re.compile(r'Sement M400: narxni faqat tushirish mumkin \(ko‘pi bilan 65\s000'))).to_be_visible()
        fill_num(page, 'Narx, 1 qop', '50 000')
        expect(page.get_by_text('Sement M400: bu narxda sotib bo‘lmaydi, tannarxdan past')).to_be_visible()
        assert '55' not in page.locator('.cart-line', has_text='Narxni faqat tushirish').first.inner_text().replace('Narx, 1 qop', '')   # tannarx ko‘rsatilmaydi
        fill_num(page, 'Narx, 1 qop', '60 000')
        expect(page.get_by_text('Sement M400: bu narxda sotib bo‘lmaydi, tannarxdan past')).to_have_count(0)
        expect(page.get_by_text(re.compile('narxni faqat tushirish mumkin \\('))).to_have_count(0)
        unfold(page, 'sale-more')
        field(page, 'Chegirma').fill('10 000')   # telefonda jami paneli ustida turadi: bosmasdan yoziladi
        expect(page.get_by_text(re.compile('Chegirma bilan tannarxdan past'))).to_be_visible()
        field(page, 'Chegirma').fill('0')
        shot(page, f'{tag}-12c-seller-price')
        step(f'{tag}: sotuvchi narxni faqat tushiradi (65 000 dan 60 000 ga), tannarxdan (55 000) past va chegirma bilan past sota olmaydi')

        # 22. Arrachi: buyruqni ko‘radi va bajaradi, lekin o‘zi buyruq bera olmaydi
        me_btn = lambda: page.locator('button.avatar.mob').click() if viewport['width'] < 900 else page.locator('.side .me').click()
        def login_owner():
            page.locator('#login').fill('abdulla'); page.locator('#pass').fill('qattiq-parol-1')
            page.get_by_role('button', name='Kirish').click()
            expect(page.get_by_text('4 xonali PIN')).to_be_visible(); pin(page, '1234'); pin(page, '1234')
        me_btn(); page.get_by_role('button', name='Chiqish').click()
        login_owner()
        page.goto(URL + '#/staff')
        page.locator('td', has_text='Dilshod').first.click()
        acc = page.locator('section[aria-label="Ilovaga kirish"]')
        expect(acc.get_by_text('Hali login yo‘q')).to_be_visible()
        acc.get_by_role('button', name='Login va parol berish').click()
        expect(field(page, 'Ismi')).to_have_value('Dilshod')
        expect(field(page, 'Roli')).to_have_value('arrachi')
        expect(page.locator('.sheet label.field', has_text='Hodim kartasi').locator('select option:checked')).to_have_text('Dilshod')
        field(page, 'Login').fill('dilshod')
        page.locator('.sheet input[type=password]').fill('arrachi-123')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Saqlandi')
        expect(acc.locator('.kv', has_text='Login')).to_contain_text('dilshod')
        step(f'{tag}: arrachiga login va parol hodim kartasidan berildi (ismi, roli, kartasi o‘zi tanlandi)')
        me_btn(); page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('dilshod'); page.locator('#pass').fill('arrachi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('hali tasdiqlanmagan')).to_be_visible()
        page.get_by_role('button', name='Boshqa login bilan kirish').click()
        login_owner()
        page.goto(URL + '#/settings')
        page.get_by_role('button', name='Foydalanuvchilar').click()
        page.get_by_role('button', name='Tasdiqlash').first.click()
        me_btn(); page.get_by_role('button', name='Chiqish').click()
        page.locator('#login').fill('dilshod'); page.locator('#pass').fill('arrachi-123')
        page.get_by_role('button', name='Kirish').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible()
        pin(page, '4321'); pin(page, '4321')
        page.goto(URL + '#/home')
        expect(page.get_by_role('heading', name=re.compile('Mening ishim'))).to_be_visible()
        expect(page.locator('.fig', has_text='ish haqi').locator('.b', has_text='163 500')).to_be_visible()   # 109 taxta × 1 500; brus uchun haq yo‘q
        expect(page.get_by_text(re.compile('arrachi haqi belgilanmagan: Brus'))).to_be_visible()
        assert not re.search(r'\bfoyda\b', page.inner_text('main').lower())
        page.get_by_role('button', name='Yukdan oldim').click()
        expect(page.locator('.sheet')).to_be_visible()
        expect(page.locator('.sheet').get_by_text(re.compile('Yukdan olish|yo‘q'))).to_be_visible()
        shot(page, f'{tag}-12b2-sawyer-take')
        page.locator('.sheet').get_by_role('button', name='Yopish').click(); sheet_closed(page)
        shot(page, f'{tag}-12b-sawyer-home')
        page.goto(URL + '#/saw')
        card = page.locator('article.order')
        expect(card).to_be_visible()
        expect(card.get_by_text('9 / 9 dona')).to_be_visible()
        expect(card.get_by_role('button', name='Yog‘och berish')).to_be_visible()
        expect(card.get_by_role('button', name='Yopish')).to_have_count(0)
        expect(page.get_by_role('button', name='Arrachiga buyruq')).to_have_count(0)
        expect(page.get_by_role('button', name='Andoza', exact=True)).to_have_count(0)
        shot(page, f'{tag}-13-sawyer')
        step(f'{tag}: arrachi o‘z buyrug‘ini ko‘radi; buyruq va andoza bera olmaydi')
        b.close()

def run_touch():
    """Telefon sensori (iPhone o‘lchami, barmoq bilan bosish): ro‘yxatdan tanlash, yangi qo‘shish, surishda tanlanmaslik"""
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None)
        dev = {k: v for k, v in p.devices['iPhone 13'].items() if k != 'default_browser_type'}
        ctx = b.new_context(**dev, locale='uz-UZ', timezone_id='Asia/Tashkent')
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'[touch] pageerror: {e}'))
        page.goto(URL)
        expect(page.get_by_text('Birinchi sozlash')).to_be_visible(timeout=10000)
        field(page, 'Biznes nomi').fill('Sinov'); field(page, 'Ismingiz').fill('Ali'); field(page, 'Login').fill('ali')
        page.locator('#p1').fill('qattiq-parol-1'); page.locator('#p2').fill('qattiq-parol-1')
        field(page, 'dollar kursi').fill('12 000')
        page.get_by_role('button', name='Boshlash').tap()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible(timeout=10000)
        for d in '12341234': page.locator('.keypad button', has_text=re.compile('^' + d + '$')).tap()
        expect(page.locator('.top')).to_be_visible(timeout=10000)
        page.goto(URL + '#/products')
        page.locator('.seg button', has_text='Qurilish mollari').first.tap()   # filtr: tovarlar
        page.get_by_role('button', name='Mahsulot', exact=True).first.tap()
        expect(page.locator('.sheet .sheet-h', has_text='Yangi tovar')).to_be_visible()   # filtrga qarab tovar oldindan tanlandi
        pk = page.locator('.sheet label.field', has_text='Kategoriya')
        pk.locator('button.inp').tap()
        pk.locator('button.li', has_text='Asboblar').tap()
        expect(pk.locator('button.inp')).to_have_text(re.compile('Asboblar'))
        pk.locator('button.inp').tap()
        pk.locator('input').tap(); pk.locator('input').type('Gipsokarton')
        pk.locator('button.li', has_text='Yangi kategoriya').tap()
        expect(pk.locator('button.inp')).to_have_text(re.compile('Gipsokarton'))
        pk.locator('button.inp').tap()
        box = pk.locator('button.li', has_text='Tom yopish').bounding_box()
        cdp = ctx.new_cdp_session(page)
        x, y = box['x'] + 40, box['y'] + 20
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        for k in range(1, 6): cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y - k * 12}]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        expect(pk.locator('button.li.on')).to_have_text(re.compile('Gipsokarton'))   # surish tanlamadi
        pk.locator('button.li', has_text='Mahkamlagichlar').tap()
        expect(pk.locator('button.inp')).to_have_text(re.compile('Mahkamlagichlar'))
        shot(page, 'touch-picker')
        step('touch: ro‘yxatdan barmoq bilan tanlash, yangi qo‘shish, surishda tanlanmaydi')
        b.close()

def run_reset():
    """Sinov rejimi: banner, sinov ma’lumotlarini tozalash (mahsulot saqlanadi), haqiqiy ishni boshlash"""
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None)
        ctx = b.new_context(viewport={'width': 1280, 'height': 860}, locale='uz-UZ', timezone_id='Asia/Tashkent')
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'[reset] pageerror: {e}'))
        page.goto(URL)
        expect(page.get_by_text('Birinchi sozlash')).to_be_visible(timeout=10000)
        field(page, 'Biznes nomi').fill('Sinov'); field(page, 'Ismingiz').fill('Ali'); field(page, 'Login').fill('ali')
        page.locator('#p1').fill('qattiq-parol-1'); page.locator('#p2').fill('qattiq-parol-1')
        fill_num(page, 'dollar kursi', '12 000')
        page.get_by_role('button', name='Boshlash').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible(timeout=10000)
        pin(page, '1234'); pin(page, '1234')
        banner = page.locator('.test-banner')
        expect(banner).to_contain_text('SINOV REJIMI', timeout=10000)
        # sinov ma’lumotlari: tovar va harajat
        page.goto(URL + '#/products')
        page.get_by_role('button', name='Mahsulot', exact=True).first.click()
        page.locator('.sheet .seg button', has_text='Qurilish mollari (tovar)').click()
        field(page, 'Nomi').fill('Mix 100')
        fill_num(page, 'Sotuv narxi', '20 000')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        page.goto(URL + '#/expenses')
        page.get_by_role('button', name=re.compile('^Harajat$')).click()
        fill_num(page, 'Summa', '77 000')
        page.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Harajat yozildi'); sheet_closed(page)
        expect(page.get_by_text(re.compile(r'77\s000')).first).to_be_visible()
        # boshqarish: namuna ma’lumotlar
        banner.get_by_role('link', name='Boshqarish').click()
        expect(page.get_by_role('heading', name='Sinov rejimi')).to_be_visible()
        expect(page.get_by_text(re.compile('Jami o‘chiriladi'))).to_contain_text('harajat 1')
        page.get_by_role('button', name='Namuna ma’lumotlarni yuklash').click()
        page.locator('.sheet').get_by_role('button', name='Yuklash').click()
        toast_has(page, 'Namuna yuklandi')
        expect(page.locator('.chip', has_text=re.compile(r'\d+ ta yozuv'))).to_be_visible()
        shot(page, 'reset-01-panel')
        step('sinov: namuna ma’lumotlar yuklandi (mahsulot, yuk, arra, sotuv, to‘lov)')
        # partiyalar: narxi har xil 2 yuk — alohida turadi va ogohlantiriladi
        page.goto(URL + '#/stock')
        lw = page.locator('section.alert', has_text='Tannarxi har xil partiyalar')
        expect(lw).to_be_visible()
        expect(lw).to_contain_text('Taxta 25×150, 6 m')
        expect(lw).to_contain_text('2-partiya (yangi)')
        shot(page, 'reset-02-lots')
        lw.locator('.stack', has_text='Taxta 25×150, 6 m').first.get_by_role('button', name='Narx belgilash').click()
        sh = page.locator('.sheet')
        expect(sh.get_by_text('1-partiya (eski)')).to_be_visible()
        f = sh.locator('label.field', has_text='Sotuv narxi').first.locator('input')
        f.click(); f.fill(''); f.type('3700000'); f.blur()
        sh.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Narxlar saqlandi'); sheet_closed(page)
        page.goto(URL + '#/sales/new')
        expect(page.locator('.cat-tile', has_text='1-partiya, eski').filter(has_text='Taxta 25×150, 6 m')).to_contain_text(re.compile(r'3\s700\s000'))
        page.locator('.cat-tile', has_text='Taxta 25×150, 6 m').filter(has_text='2-partiya').click()
        fill_num(page, 'Miqdor', '45')
        expect(page.get_by_text(re.compile('Partiyada yetarli emas'))).to_be_visible()
        fill_num(page, 'Miqdor', '5')
        fill_num(page, 'Naqd', '427 500')   # 5 × 0,0225 m³ × 3 800 000
        page.get_by_role('button', name='Sotuvni yakunlash').click()
        toast_has(page, 'Sotuv saqlandi')
        step('partiyalar: tannarxi har xil — alohida turadi, eskisiga narx belgilandi, sotuvda alohida qator, partiya qoldig‘i tekshiriladi')
        # arra: standart bo‘yicha bir qadamda
        page.goto(URL + '#/saw')
        unfold(page, 'saw-std')
        expect(page.get_by_role('heading', name='Bitta yog‘ochdan nima chiqadi')).to_be_visible()
        expect(page.locator('article', has_text='15×15 sm, 6 m → 4 Taxta + 1 Brus')).to_contain_text('Arrachi haqi: 9')
        page.get_by_role('button', name='Arraladim').first.click()
        sh = page.locator('.sheet')
        expect(sh.locator('select').nth(1)).to_contain_text('✓')
        sh.locator('.stepper').first.locator('button[aria-label="Ko‘paytirish"]').click()   # 2 dona yog‘och
        sh.locator('button.chip', has_text='Anvar').click()
        expect(sh.get_by_text(re.compile(r'Arrachi haqi'))).to_be_visible()
        expect(sh.locator('.kv', has_text='Arrachi haqi')).to_contain_text(re.compile(r'19\s200'))   # 2 × (4×6×300 + 6×400)
        shot(page, 'reset-03-cut')
        sh.get_by_role('button', name='Saqlash').click()
        toast_has(page, 'Saqlandi: 2 dona yog‘och')
        expect(page.locator('article', has_text='15×15 sm, 6 m → 4 Taxta + 1 Brus').locator('.chip')).to_have_text('2 dona')
        page.goto(URL + '#/settings'); page.get_by_role('button', name='Stanok va standart').click()
        expect(page.locator('.li', has_text='15×15 sm, 6 m → 4 Taxta + 1 Brus')).to_be_visible()
        step('arra: “Arraladim” standart bo‘yicha — mos yog‘och o‘zi tanlandi, mahsulot va ish haqi (1 metr) hisoblandi')
        # yuk qabul: qurilish mollari
        page.goto(URL + '#/loads/new')
        page.locator('.seg button', has_text='Qurilish mollari').first.click()
        page.locator('label.field', has_text='Ta’minotchi').locator('input').fill('Qurilish')
        page.locator('.panel .li', has_text='Qurilish bozori').click()
        sel = page.locator('.line-ed select').first
        sel.select_option(sel.evaluate("s => [...s.options].find(o => o.text.startsWith('Sement'))?.value"))
        fill_num(page, 'Miqdor', '10')
        f = page.locator('.line-ed label.field', has_text='Kirim narxi').locator('input')
        f.click(); f.fill(''); f.type('60000'); f.blur()
        expect(page.get_by_text(re.compile(r'og‘irligi 500\skg')).first).to_be_visible()
        fill_num(page, 'Hozir to‘landi', '600 000')
        shot(page, 'reset-04-load-goods')
        page.get_by_role('button', name='Tovarni qabul qilish').click()
        toast_has(page, 'Tovar kirimi saqlandi')
        expect(page.locator('td', has_text='10 qop')).to_be_visible()
        step('yuk qabul: qurilish mollari (o‘z birligi, og‘irligi bilan) — tovar kirimi')
        # qayta ishga tushirish: egasi 1 marta
        page.goto(URL + '#/settings?tab=test')
        page.get_by_role('button', name='Qayta ishga tushirish', exact=True).last.click()
        sh = page.locator('.sheet')
        expect(sh.get_by_role('button', name='Qayta ishga tushirish')).to_be_disabled()
        sh.locator('input').fill('qayta1')
        sh.get_by_role('button', name='Qayta ishga tushirish').click()
        toast_has(page, 'QAYTA deb yozing')
        expect(banner).to_be_visible()
        page.get_by_role('button', name='Qayta ishga tushirish', exact=True).last.click()
        with page.expect_download() as dl:
            sh.locator('input').fill('QAYTA')
            sh.get_by_role('button', name='Qayta ishga tushirish').click()
        assert dl.value.suggested_filename.startswith('zaxira_')
        toast_has(page, 'Qayta ishga tushirildi')
        expect(banner).to_have_count(0)
        expect(page.get_by_role('heading', name='Haqiqiy ish')).to_be_visible()
        expect(page.get_by_text('1 marta ishlatilgan')).to_be_visible()
        expect(page.locator('button.btn.danger', has_text='Qayta ishga tushirish')).to_have_count(0)
        page.reload()
        expect(page.locator('.keypad').or_(page.locator('.top'))).to_be_visible(timeout=10000)
        if page.locator('.keypad').count(): pin(page, '1234')
        page.goto(URL + '#/products')
        expect(page.get_by_text('Mix 100').first).to_be_visible()                 # o‘zimiz qo‘shgan mahsulot saqlandi
        expect(page.get_by_text('Taxta 25×150, 6 m')).to_have_count(0)            # namuna mahsulot o‘chdi
        page.goto(URL + '#/settings')
        expect(page.locator('.rate-line')).to_contain_text(re.compile(r'12\s000'))   # joriy kurs qayta yozildi
        page.goto(URL + '#/expenses')
        expect(page.get_by_text(re.compile(r'77\s000'))).to_have_count(0)
        expect(page.locator('.test-banner')).to_have_count(0)
        shot(page, 'reset-05-live')
        step('qayta ishga tushirish: zaxira yuklandi, tasdiq so‘zi, namuna va amallar o‘chdi, mahsulot va kurs saqlandi, egasiga 1 marta')
        b.close()

def run_scenario():
    """To‘liq ssenariy (mijoz holati): 12 m, 20×20 sm yog‘och 30 dona → buyruq DONADA (10 dona), standart bo‘yicha
    strapila va reka, kutilgan/haqiqiy hisob 1 dona yog‘ochdan, yangi mahsulotni buyruq ichidan qo‘shish, tovar arradan chiqmaydi,
    arrachi haqi, sotuv, ombor va yuk qoldig‘i"""
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None)
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, locale='uz-UZ', timezone_id='Asia/Tashkent', has_touch=True, is_mobile=True)
        page = ctx.new_page()
        page.on('pageerror', lambda e: errors.append(f'[ssenariy] pageerror: {e}'))
        page.on('console', lambda m: errors.append(f'[ssenariy] console {m.type}: {m.text}') if m.type == 'error' else None)
        page.goto(URL)
        expect(page.get_by_text('Birinchi sozlash')).to_be_visible(timeout=10000)
        field(page, 'Biznes nomi').fill('Torets'); field(page, 'Ismingiz').fill('Muhammadsodiq'); field(page, 'Login').fill('admin')
        page.locator('#p1').fill('qattiq-parol-1'); page.locator('#p2').fill('qattiq-parol-1')
        fill_num(page, 'dollar kursi', '12 000')
        page.get_by_role('button', name='Boshlash').click()
        expect(page.get_by_text('4 xonali PIN')).to_be_visible(timeout=10000)
        pin(page, '1234'); pin(page, '1234')
        expect(page.locator('.top')).to_be_visible(timeout=10000)

        # 1. Mahsulotlar: strapila va reka (1 dona narxi, arrachi haqi 1 dona uchun) + tovar (arradan chiqmaydi)
        def wood(kind, name, t, w, price, pay):
            page.goto(URL + '#/products')
            page.get_by_role('button', name='Mahsulot', exact=True).first.click()
            page.locator('.sheet .seg button', has_text=kind).first.click()
            fill_num(page, 'Qalinligi', t); fill_num(page, 'Eni', w); fill_num(page, 'Uzunligi', '12000')
            field(page, 'Nomi').fill(name)
            page.locator('.sheet label.field', has_text='Narx qaysi birlikda').locator('.seg button', has_text='1 dona').click()
            fill_num(page, 'Sotuv narxi', price)
            page.locator('.sheet label.field', has_text='Nima uchun').locator('.seg button', has_text='1 dona').click()
            fill_num(page, 'Arrachi haqi', pay)
            page.get_by_role('button', name='Saqlash').click()
            toast_has(page, 'Mahsulot saqlandi'); sheet_closed(page)
        wood('Boshqa', 'Strapila 50×150', '50', '150', '360 000', '3 000')
        wood('Reyka', 'Reka 25×50', '25', '50', '60 000', '1 000')
        page.get_by_role('button', name='Mahsulot', exact=True).first.click()
        page.locator('.sheet .seg button', has_text='Qurilish mollari (tovar)').click()
        field(page, 'Nomi').fill('Forevr'); fill_num(page, 'Sotuv narxi', '36 000')
        page.get_by_role('button', name='Saqlash').click(); sheet_closed(page)
        step('ssenariy: mahsulotlar — strapila 50×150 va reka 25×50 (12 m, 1 dona narxi), tovar Forevr')

        # 2. Arrachi (ishbay, mahsulot turiga qarab)
        page.goto(URL + '#/staff')
        page.get_by_role('button', name=re.compile('^Hodim$')).click()
        field(page, 'Ismi').fill('Oybek')
        page.get_by_role('button', name='Saqlash').click(); toast_has(page, 'Hodim saqlandi')

        # 3. Yuk: 12 m, 20×20 sm, 30 dona = 30 × 0,48 = 14,4 m³
        page.goto(URL + '#/loads/new')
        page.locator('label.field', has_text='Ta’minotchi').locator('input').fill('Sibir Les')
        page.get_by_role('button', name=re.compile('Yangi ta’minotchi')).click()
        field(page, 'Mashina raqami').fill('40 777 aaa')
        fill_num(page, 'Uzunlik', '12'); fill_num(page, 'Eni', '20'); fill_num(page, 'Qalinligi', '20')
        page.locator('label.field', has_text='Soni').locator('input').fill('30')
        expect(page.locator('tfoot').get_by_text('14,400 m³')).to_be_visible()
        fill_num(page, '1 m³ narxi', '128')
        page.get_by_role('button', name='Yukni qabul qilish').click()
        toast_has(page, 'Yuk qabul qilindi')
        step('ssenariy: yuk 12 m × 20×20 sm × 30 dona = 14,4 m³ (1 dona 0,48 m³)')

        # 4. Kesish standarti: 1 dona yog‘och → 2 strapila + 4 reka
        page.goto(URL + '#/saw')
        expect(page.locator('section[data-fold="saw-std"] .fold-h')).to_have_attribute('aria-expanded', 'false')   # odatda yopiq
        unfold(page, 'saw-std')
        page.get_by_role('button', name='Standart', exact=True).click()
        ysel = page.locator('.sheet label.field', has_text='Qabul qilingan yukdan').locator('select')
        expect(ysel.locator('option', has_text='20×20')).to_have_count(1)
        ysel.select_option(index=1)                                                   # yukdagi o‘lcham tanlandi
        expect(field(page, 'Uzunligi')).to_have_value('12'); expect(field(page, 'Eni')).to_have_value('20'); expect(field(page, 'Qalinligi')).to_have_value('20')
        outs = page.locator('.sheet .io-out label.field', has_text='Mahsulot').locator('select')
        outs.nth(0).select_option(label='Strapila 50×150')
        page.locator('.sheet .io-out .stepper input').nth(0).fill('2')
        page.locator('.sheet').get_by_role('button', name='Yana mahsulot').click()
        outs.nth(1).select_option(label='Reka 25×50')
        page.locator('.sheet .io-out .stepper input').nth(1).fill('4')
        expect(page.locator('.sheet .panel.tint')).to_contain_text('0,2400 m³ (50,0%)')
        page.get_by_role('button', name='Saqlash').click(); toast_has(page, 'Standart saqlandi')
        step('ssenariy: standart 1 dona yog‘och → 2 strapila + 4 reka (chiqim 50%)')

        # 5. Buyruq DONADA: 10 dona yog‘och → kutilgan 20 strapila, 40 reka
        page.get_by_role('button', name='Arrachiga buyruq').click()
        sh = page.locator('.sheet')
        expect(sh.locator('label.field', has_text='Qaysi xom yog‘ochdan').locator('option:checked')).to_contain_text('qoldi 30 dona')
        cnt = sh.locator('label.field', has_text='Arraga necha dona').locator('input')
        expect(cnt).to_have_value('30')
        cnt.fill('10')
        calc = sh.locator('.order-calc')
        expect(calc).to_contain_text('10 dona × 0,4800 m³ = 4,800 m³')
        expect(calc.locator('.kv', has_text='1 m³ da')).to_contain_text('2,08 dona')
        expect(calc.locator('.kv', has_text='Strapila 50×150')).to_contain_text('20 dona (1 dona yog‘ochdan 2)')
        expect(calc.locator('.kv', has_text='Reka 25×50')).to_contain_text('40 dona (1 dona yog‘ochdan 4)')
        expect(calc).to_contain_text('2,400 m³ (50%)')
        first = sh.locator('.line-ed').first.locator('select')
        expect(first.locator('option', has_text='Forevr')).to_have_count(0)            # tovar arradan chiqmaydi
        expect(first.locator('option[value=""]')).to_be_disabled()                      # "Mahsulotni tanlang" tanlanmaydi
        # yangi mahsulot buyruq ichidan: avval bekor (buyruq saqlanadi), keyin qo‘shiladi
        sh.get_by_role('button', name='Yana mahsulot').click()
        third = sh.locator('.line-ed').nth(2).locator('select')
        third.select_option('+')
        expect(page.locator('.sheet .sheet-h', has_text='Yangi mahsulot')).to_be_visible()
        page.locator('.sheet').get_by_role('button', name='Bekor qilish').click()
        expect(page.locator('.sheet .sheet-h', has_text='Arrachiga buyruq')).to_be_visible()
        expect(page.locator('.sheet .order-calc')).to_contain_text('10 dona × 0,4800 m³')   # kiritilgani saqlandi
        page.locator('.sheet .line-ed').nth(2).locator('select').select_option('+')
        page.locator('.sheet .seg button', has_text='Brus').first.click()
        fill_num(page, 'Qalinligi', '100'); fill_num(page, 'Eni', '100'); fill_num(page, 'Uzunligi', '12000')
        fill_num(page, 'Sotuv narxi', '4 000 000')
        page.get_by_role('button', name='Saqlash').click(); toast_has(page, 'Mahsulot saqlandi')
        expect(page.locator('.sheet .sheet-h', has_text='Arrachiga buyruq')).to_be_visible()
        expect(page.locator('.sheet .line-ed').nth(2).locator('option:checked')).to_have_text('Brus 100×100×12000')
        page.locator('.sheet .line-ed').nth(2).get_by_role('button', name='Qatorni olib tashlash').click()
        expect(page.locator('.sheet .line-ed')).to_have_count(2)
        page.locator('.sheet button', has_text='Oybek').click()
        shot(page, 'ssenariy-01-order')
        page.get_by_role('button', name='Buyruq berish', exact=True).click()
        toast_has(page, 'Buyruq berildi'); sheet_closed(page)
        step('ssenariy: buyruq donada (10 dona = 4,8 m³, 1 m³ da 2,08 dona) → kutilgan 20 strapila, 40 reka; yangi mahsulot buyruq ichidan; tovar ro‘yxatda yo‘q')

        card = page.locator('article.order')
        for t in ['Buyruq: 10 dona', 'Berildi: 0 / 10 dona', '1 dona = 0,4800 m³', '1 m³ da 2,08 dona', '0 / 20 dona', '0 / 40 dona', 'kutilgan 2 dona', 'kutilgan 4 dona']:
            expect(card).to_contain_text(t)
        # 6. Arrachiga beriladi: buyruqdagi 10 dona o‘zi qo‘yilgan
        card.get_by_role('button', name='Yog‘och berish').click()
        expect(page.locator('.sheet .panel.tint')).to_contain_text('10 dona yog‘och'); expect(page.locator('.sheet .panel.tint')).to_contain_text('4,80 m³')
        page.get_by_role('button', name='Arraga berish', exact=True).click()
        toast_has(page, 'Arraga berildi: 10 dona'); sheet_closed(page)
        expect(card).to_contain_text('Berildi: 10 / 10 dona')
        # 7. Tayyor: 20 strapila, 38 reka (2 tasi yorildi), partiya tugadi
        card.get_by_role('button', name='Mahsulot kiritish').click()
        page.locator('.sheet .plan-pick button', has_text='Strapila').click()
        page.locator('.sheet .stepper input').fill('20')
        page.get_by_role('button', name='Kiritish', exact=True).click(); toast_has(page, 'Kiritildi'); sheet_closed(page)
        card.get_by_role('button', name='Mahsulot kiritish').click()
        page.locator('.sheet .plan-pick button', has_text='Reka').click()
        page.locator('.sheet .stepper input').fill('38')
        page.locator('.sheet label.check').click()
        page.get_by_role('button', name='Kiritish', exact=True).click(); toast_has(page, 'Kiritildi'); sheet_closed(page)
        for t in ['20 / 20 dona', '38 / 40 dona', 'haqiqatda 2 (10 dona tugagan)', 'haqiqatda 3,8 (10 dona tugagan)']:
            expect(card).to_contain_text(t)
        expect(card.locator('.per-log b.debt', has_text='3,8')).to_be_visible()        # kutilgandan kam
        shot(page, 'ssenariy-02-order-done')
        step('ssenariy: 10 dona arraga berildi (o‘zi qo‘yildi) → 20 strapila, 38 reka; 1 dona yog‘ochdan kutilgan 2 / 4, haqiqatda 2 / 3,8')

        # 8. Arrachi haqi: 20 × 3 000 + 38 × 1 000 = 98 000
        page.goto(URL + '#/staff')
        expect(page.locator('tr', has_text='Oybek')).to_contain_text(re.compile(r'98\s000'))
        # 9. Sotuv: tugagan mahsulot tanlanmaydi; tannarxdan past (egasi ham) sotib bo‘lmaydi; 5 strapila × 360 000 = 1 800 000
        page.goto(URL + '#/sales/new')
        expect(page.locator('.cat-tile', has_text='Forevr')).to_be_disabled()               # omborda yo‘q
        expect(page.locator('.cat-tile', has_text='Brus 100×100')).to_be_disabled()
        page.locator('.cat-tile', has_text='Strapila 50×150').click()
        expect(page.locator('.cat-tile.on .tick')).to_be_visible()
        expect(page.locator('label.field', has_text='Miqdor').locator('input').first).to_have_value('1')   # 1 dan boshlanadi
        fill_num(page, 'Miqdor', '5')
        fill_num(page, 'Narx, 1 dona', '100 000')
        expect(page.get_by_text(re.compile(r'Strapila 50×150: tannarxdan past sotib bo‘lmaydi'))).to_be_visible()
        expect(page.locator('.sale-line .debt', has_text='Tannarxi:')).to_be_visible()      # egasiga tannarx ko‘rsatiladi
        fill_num(page, 'Narx, 1 dona', '360 000')
        expect(page.get_by_text(re.compile(r'tannarxdan past sotib bo‘lmaydi'))).to_have_count(0)
        # ikonka nom ustiga chiqmaydi (kartochka ichida yonma-yon)
        ov = page.evaluate("""() => [...document.querySelectorAll('.cat-tile')].map((t) => { const i = t.querySelector('.p-ic').getBoundingClientRect(), n = t.querySelector('.nm').getBoundingClientRect(); return i.right <= n.left + 0.5 || i.bottom <= n.top + 0.5; })""")
        assert ov and all(ov), f'ikonka nom ustiga chiqqan: {ov}'
        # ikkinchi mahsulot: savat ixcham — oldingisi bir qatorga yig‘iladi, yangisi ochiq
        page.locator('.cat-tile', has_text='Reka 25×50').click()
        expect(page.locator('.cart-h')).to_contain_text('Savat: 2 ta mahsulot')
        expect(page.locator('.cart-line').nth(0)).not_to_have_class(re.compile(r'\bopen\b'))
        expect(page.locator('.cart-line').nth(0).locator('.cl-t')).to_contain_text('5 dona × 360 000 so‘m / dona')
        expect(page.locator('.cart-line.open')).to_contain_text('Reka 25×50')
        fill_num(page, 'Miqdor', '2')
        page.locator('.cart-line').nth(0).locator('.cl-tap').click()                        # birinchisini ochish
        expect(page.locator('.cart-line').nth(0)).to_have_class(re.compile(r'\bopen\b'))
        expect(page.locator('.cart-line.open')).to_have_count(1)
        shot(page, 'ssenariy-08-cart')
        page.get_by_role('button', name='To‘liq naqd').click()
        expect(page.locator('.big', has_text=re.compile(r'1\s920\s000'))).to_be_visible()
        page.get_by_role('button', name='Sotuvni yakunlash').click()
        toast_has(page, 'Sotuv saqlandi')
        # chek: darhol chiqadi
        expect(page.locator('.sale-ok')).to_contain_text('Sotuv saqlandi')
        rc = page.locator('section.receipt')
        expect(rc.locator('.rc-item')).to_have_count(2)
        expect(rc.locator('.rc-total')).to_contain_text('1 920 000')
        expect(rc).to_contain_text('Torets'); expect(rc).to_contain_text('Naqd')
        expect(page.get_by_role('button', name='Chekni ulashish')).to_be_visible()
        expect(page.get_by_role('button', name='Chop etish')).to_be_visible()
        time.sleep(0.8); shot(page, 'ssenariy-09-receipt')
        page.get_by_role('button', name='Yangi sotuv').click()
        expect(page.locator('.top', has_text='Yangi sotuv')).to_be_visible()
        # 10. Ombor: strapila 15, reka 38; yuk qoldig‘i 20 dona (9,6 m³)
        page.goto(URL + '#/stock')
        page.locator('.seg button', has_text='dona').first.click()
        expect(page.locator('tr', has_text='Strapila 50×150').locator('td b', has_text='15 dona')).to_be_visible()
        expect(page.locator('tr', has_text='Reka 25×50').locator('td b', has_text='36 dona')).to_be_visible()
        page.goto(URL + '#/saw')
        page.get_by_role('button', name='Arrachiga buyruq').click()
        expect(page.locator('.sheet label.field', has_text='Qaysi xom yog‘ochdan').locator('option:checked')).to_contain_text('qoldi 20 dona')
        expect(page.locator('.sheet label.field', has_text='Arraga necha dona').locator('input')).to_have_value('20')
        expect(page.locator('.sheet .order-calc')).to_contain_text('20 dona × 0,4800 m³ = 9,600 m³')
        page.locator('.sheet').get_by_role('button', name='Bekor qilish').click(); sheet_closed(page)
        shot(page, 'ssenariy-03-saw')
        step('ssenariy: arrachi haqi 98 000; tugagan mahsulot tanlanmaydi, tannarxdan past sotilmaydi; savat ixcham, sotuv 5 strapila + 2 reka = 1 920 000, chek chiqdi; ombor strapila 15, reka 36; yukda 20 dona (9,6 m³) qoldi')

        # 11. Buyruqsiz arraga berish: mos standart o‘zi tanlanadi; yangi standart shu oynadan
        page.get_by_role('button', name='Yog‘ochni arraga berish').click()
        sh = page.locator('.sheet')
        plus = sh.locator('.row', has_text='qoldi 20 ta').locator('button[aria-label="Ko‘paytirish"]')
        plus.click(); plus.click()
        sh.locator('button.chip', has_text='Oybek').click()
        stdsel = sh.locator('label.field', has_text='Nima arralanadi').locator('select')
        expect(stdsel.locator('option:checked')).to_contain_text('✓')
        expect(sh.locator('.std-plan .row', has_text='Strapila')).to_contain_text('4 dona')   # 2 × 2
        expect(sh.locator('.std-plan .row', has_text='Reka')).to_contain_text('8 dona')       # 4 × 2
        stdsel.select_option('+')
        expect(page.locator('.sheet .sheet-h', has_text='Yangi kesish standarti')).to_be_visible()
        expect(field(page, 'Uzunligi')).to_have_value('12'); expect(field(page, 'Eni')).to_have_value('20')   # yukdagi o‘lcham o‘zi
        page.locator('.sheet').get_by_role('button', name='Bekor qilish').click()
        expect(page.locator('.sheet .sheet-h', has_text='arraga berish')).to_be_visible()
        expect(page.locator('.sheet .panel.tint')).to_contain_text('2 dona yog‘och')           # kiritilgani saqlandi
        page.locator('.sheet label.field', has_text='Nima arralanadi').locator('select').select_option('+')
        page.locator('.sheet .io-out label.field', has_text='Mahsulot').locator('select').nth(0).select_option(label='Strapila 50×150')
        page.locator('.sheet .io-out .stepper input').nth(0).fill('3')
        field(page, 'Standart nomi').fill('3 strapila')
        page.get_by_role('button', name='Saqlash va davom etish').click(); toast_has(page, 'Standart saqlandi')
        sh = page.locator('.sheet')
        expect(sh.locator('label.field', has_text='Nima arralanadi').locator('option:checked')).to_contain_text('3 strapila')
        expect(sh.locator('.std-plan')).to_contain_text('6 dona')
        expect(sh.locator('.panel.tint')).to_contain_text('2 dona yog‘och')
        expect(sh.locator('button.chip[aria-pressed="true"]', has_text='Oybek')).to_be_visible()   # arrachi ham saqlandi
        time.sleep(0.4); shot(page, 'ssenariy-04-batch-std')
        page.get_by_role('button', name='Arraga berish', exact=True).click(); toast_has(page, 'Arraga berildi: 2 dona'); sheet_closed(page)
        expect(page.locator('.std-expect')).to_contain_text('Strapila 0 / 6')
        page.get_by_role('button', name='Tayyor kiritish').first.click()
        page.locator('.sheet .plan-pick button', has_text='Strapila').click()
        expect(page.locator('.sheet .stepper input')).to_have_value('6')                     # kutilgani o‘zi qo‘yildi
        page.get_by_role('button', name='Kiritish', exact=True).click(); toast_has(page, 'Kiritildi'); sheet_closed(page)
        expect(page.locator('.std-expect')).to_contain_text('Strapila 6 / 6')
        step('ssenariy: standart yukdagi o‘lchamdan tanlandi; arraga berishda mos standart o‘zi (✓), yangi standart shu oynadan (bekor/saqlash), kutilgan 6 dona o‘zi qo‘yildi')

        # 12. Mahsulotsiz yopilgan partiya: arra sexida va hodimda ogohlantiriladi; yog‘och donasi asosi; qayta ochish
        page.get_by_role('button', name='Yog‘ochni arraga berish').click()
        page.locator('.sheet .row', has_text='qoldi 18 ta').locator('button[aria-label="Ko‘paytirish"]').click()
        page.locator('.sheet button.chip', has_text='Oybek').click()
        page.get_by_role('button', name='Arraga berish', exact=True).click(); toast_has(page, 'Arraga berildi: 1 dona'); sheet_closed(page)
        page.locator('.panel .stack', has_text=re.compile(r':\s1\sdona,')).get_by_role('button', name='Partiya tugadi').click()
        page.locator('.sheet').get_by_role('button', name='Yakunlash').click(); sheet_closed(page)
        expect(page.locator('section[data-fold="saw-done"] .fold-h')).to_contain_text('1 tasidan mahsulot kiritilmagan')
        page.goto(URL + '#/staff')
        page.locator('td', has_text='Oybek').first.click()
        calc = page.locator('section.pay-calc')
        expect(calc.locator('.alert')).to_contain_text('1 ta partiyadan (1 dona yog‘och) mahsulot kiritilmagan')
        page.get_by_role('button', name='Tahrirlash').click()
        page.locator('.sheet .seg button', has_text='Arralangan yog‘och, dona').click()
        fill_num(page, '1 dona arralangan', '150')
        page.get_by_role('button', name='Saqlash').click(); toast_has(page, 'Hodim saqlandi'); sheet_closed(page)
        expect(page.locator('.top')).to_contain_text('150 so‘m / 1 dona yog‘och')
        expect(calc).to_contain_text('Hisob: 11 dona yog‘och × 150 so‘m = 1 650 so‘m')      # 10 (buyruq) + 1; 2 donalik partiya hali arrada
        assert_fits(page, 'hodim')
        shot(page, 'ssenariy-05-pay')
        page.goto(URL + '#/saw')
        unfold(page, 'saw-done')
        page.locator('section[data-fold="saw-done"] .li.warn-li').get_by_role('button', name='Qayta ochish').click()
        page.locator('.sheet').get_by_role('button', name='Qayta ochish').click()
        toast_has(page, 'Partiya qayta ochildi')
        expect(page.locator('section[data-fold="saw-done"] .fold-h')).not_to_contain_text('mahsulot kiritilmagan')
        step('ssenariy: mahsulotsiz yopilgan partiya belgilandi; hodimda hisob va ogohlantirish; “arralangan yog‘och, dona” asosi 11 × 150 = 1 650; partiya qayta ochildi')

        # 13. Telefonda ixcham: ikkinchi darajali bo‘limlar yopiq, hech narsa ekrandan chiqmaydi (390 va 320 px)
        page.goto(URL + '#/home'); time.sleep(0.4)
        for fid in ['home-daily', 'home-control', 'home-journal', 'home-hours']:
            expect(page.locator(f'section[data-fold="{fid}"] .fold-h')).to_have_attribute('aria-expanded', 'false')
        expect(page.locator('.test-banner .grow')).to_be_hidden()
        for w in [390, 320]:
            page.set_viewport_size({'width': w, 'height': 760})
            for path in ['home', 'saw', 'sales/new', 'loads/new', 'stock', 'products', 'staff', 'settings']:
                page.goto(URL + '#/' + path); time.sleep(0.5)
                assert_fits(page, f'{path} ({w} px)')
        shot(page, 'ssenariy-06-320')
        page.set_viewport_size({'width': 390, 'height': 844})
        page.goto(URL + '#/home'); time.sleep(0.5)
        shot(page, 'ssenariy-07-home')
        step('ssenariy: telefonda bo‘limlar yopiq (bosilsa ochiladi), 390 va 320 px da hech narsa ekrandan chiqmaydi')

        # 14. Rollar: arrachi va sotuvchi o‘z telefonidan
        def me_out():
            page.locator('button.avatar.mob').click(); page.get_by_role('button', name='Chiqish').click()
            expect(page.locator('#login')).to_be_visible()
        def login(u, pw):
            page.locator('#login').fill(u); page.locator('#pass').fill(pw); page.get_by_role('button', name='Kirish').click()
        def owner_in():
            login('admin', 'qattiq-parol-1')
            expect(page.get_by_text('4 xonali PIN')).to_be_visible(); pin(page, '1234'); pin(page, '1234')
            expect(page.locator('.top')).to_be_visible()
        def approve(name):
            page.goto(URL + '#/settings'); page.get_by_role('button', name='Foydalanuvchilar').click()
            page.locator('.li', has_text=name).first.wait_for()
            page.get_by_role('button', name='Tasdiqlash').first.click()
        def give_login(name, login_, pw, role_):
            page.goto(URL + '#/staff'); page.locator('td', has_text=name).first.click()
            page.locator('section[aria-label="Ilovaga kirish"]').get_by_role('button', name='Login va parol berish').click()
            expect(field(page, 'Roli')).to_have_value(role_)
            field(page, 'Login').fill(login_); page.locator('.sheet input[type=password]').fill(pw)
            page.get_by_role('button', name='Saqlash').click(); toast_has(page, 'Saqlandi'); sheet_closed(page)
        def clean(where):
            t = page.inner_text('main')
            assert not re.search(r'\bfoyda\b', t.lower()) and 'Tannarx' not in t and 'tannarxi' not in t.lower(), f'{where}: foyda/tannarx ko‘rinib qoldi'
            assert_fits(page, where)
        page.goto(URL + '#/staff')
        page.get_by_role('button', name=re.compile('^Hodim$')).click()
        field(page, 'Ismi').fill('Jasur'); field(page, 'Lavozimi').select_option('Sotuvchi')
        page.get_by_role('button', name='Saqlash').click(); toast_has(page, 'Hodim saqlandi')
        give_login('Oybek', 'oybek', 'arrachi-777', 'arrachi')
        give_login('Jasur', 'jasur', 'sotuvchi-777', 'sotuvchi')
        me_out(); login('oybek', 'arrachi-777')
        expect(page.get_by_text('hali tasdiqlanmagan')).to_be_visible()                     # yangi telefon — egasi tasdiqlaydi
        page.get_by_role('button', name='Boshqa login bilan kirish').click()
        owner_in(); approve('Oybek'); me_out()
        login('oybek', 'arrachi-777'); expect(page.get_by_text('4 xonali PIN')).to_be_visible(); pin(page, '1111'); pin(page, '1111')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        # arrachi: bosh sahifa, taqiqlangan bo‘limlar, yukdan olish, tayyor mahsulot, o‘z ish haqi
        expect(page.get_by_role('button', name='Yukdan oldim')).to_be_visible()
        clean('arrachi: bosh')
        for path in ['reports', 'sales', 'sales/new', 'products', 'clients', 'loads', 'journal', 'audit', 'stock', 'debts', 'expenses']:
            page.goto(URL + '#/' + path); expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        for path in ['saw', 'staff', 'settings']:
            page.goto(URL + '#/' + path); time.sleep(0.4); clean(f'arrachi: {path}')
        page.goto(URL + '#/staff')
        expect(page.locator('main')).not_to_contain_text('Jasur')                                # boshqalarning haqi ko‘rinmaydi
        expect(page.locator('main')).to_contain_text('Oybek')
        page.goto(URL + '#/home')
        page.get_by_role('button', name='Yukdan oldim').click()
        sh = page.locator('.sheet')
        expect(sh.locator('.sheet-h', has_text='Yukdan olish')).to_be_visible()
        expect(sh.locator('button.chip[aria-pressed="true"]', has_text='Oybek')).to_be_visible()  # o‘zi tanlangan
        sh.locator('.row', has_text=re.compile(r'qoldi \d+ ta')).first.locator('button[aria-label="Ko‘paytirish"]').click()
        sh.get_by_role('button', name='Yukdan oldim').click()
        toast_has(page, 'Belgilandi: 1 dona'); sheet_closed(page)
        page.get_by_role('button', name='Tayyor mahsulot', exact=True).click()
        page.locator('.sheet label.field', has_text='Mahsulot').locator('select').select_option(label='Reka 25×50')
        page.locator('.sheet .stepper input').fill('2')
        page.get_by_role('button', name='Kiritish', exact=True).click(); toast_has(page, 'Kiritildi'); sheet_closed(page)
        shot(page, 'ssenariy-10-sawyer')
        step('ssenariy: arrachi — telefondan kirdi (egasi tasdiqladi), foyda/tannarx yo‘q, taqiqlangan bo‘limlar yopiq, yukdan oldi (o‘zi tanlangan), tayyor mahsulot kiritdi, faqat o‘z ish haqi')

        me_out(); login('jasur', 'sotuvchi-777')
        expect(page.get_by_text('hali tasdiqlanmagan')).to_be_visible()
        page.get_by_role('button', name='Boshqa login bilan kirish').click()
        owner_in(); approve('Jasur'); me_out()
        login('jasur', 'sotuvchi-777'); expect(page.get_by_text('4 xonali PIN')).to_be_visible(); pin(page, '2222'); pin(page, '2222')
        expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        clean('sotuvchi: bosh')
        expect(page.get_by_role('button', name='Yukdan oldim')).to_have_count(0)
        for path in ['reports', 'loads', 'journal', 'audit', 'staff', 'supply', 'suppliers']:
            page.goto(URL + '#/' + path); expect(page.locator('.top b', has_text='Bosh panel')).to_be_visible()
        for path in ['sales', 'clients', 'debts', 'expenses', 'stock', 'products', 'saw', 'settings']:
            page.goto(URL + '#/' + path); time.sleep(0.4); clean(f'sotuvchi: {path}')
        page.goto(URL + '#/sales/new')
        page.locator('.cat-tile', has_text='Strapila 50×150').click()
        fill_num(page, 'Narx, 1 dona', '400 000')
        expect(page.get_by_text(re.compile(r'Strapila 50×150: narxni faqat tushirish mumkin'))).to_be_visible()
        fill_num(page, 'Narx, 1 dona', '100 000')
        expect(page.get_by_text('Strapila 50×150: bu narxda sotib bo‘lmaydi, tannarxdan past')).to_be_visible()
        clean('sotuvchi: sotuv (tannarx ko‘rinmaydi)')
        fill_num(page, 'Narx, 1 dona', '350 000')
        page.get_by_role('button', name='To‘liq naqd').click()
        page.get_by_role('button', name='Sotuvni yakunlash').click(); toast_has(page, 'Sotuv saqlandi')
        expect(page.locator('section.receipt')).to_contain_text('Sotuvchi: Jasur')
        clean('sotuvchi: chek')
        page.get_by_role('button', name=re.compile('Qaytarish')).click()
        page.locator('.stepper button[aria-label="Ko‘paytirish"]').first.click()
        page.get_by_role('button', name='Qaytarishni saqlash').click(); toast_has(page, 'Qaytarish saqlandi')
        shot(page, 'ssenariy-11-seller')
        step('ssenariy: sotuvchi — telefondan kirdi, foyda/tannarx hech qayerda yo‘q, taqiqlangan bo‘limlar yopiq, narx faqat tushadi va tannarxdan past emas, chek va qaytarish ishlaydi')
        b.close()

for vp, tag in [] if os.environ.get('ONLY') else [({'width': 390, 'height': 844}, 'mob'), ({'width': 1440, 'height': 900}, 'desk')]:
    try:
        run(vp, tag)
    except Exception as e:
        print('✗ XATO', tag, ':', str(e)[:2500])
        errors.append(f'[{tag}] FAIL: {str(e)[:500]}')
        break

if not errors and not os.environ.get('ONLY'):
    try:
        run_touch()
    except Exception as e:
        print('✗ XATO touch :', str(e)[:2500])
        errors.append(f'[touch] FAIL: {str(e)[:500]}')

if not errors:
    try:
        run_scenario()
    except Exception as e:
        print('✗ XATO ssenariy :', str(e)[:2500])
        errors.append(f'[ssenariy] FAIL: {str(e)[:500]}')

if not errors:
    try:
        run_reset()
    except Exception as e:
        print('✗ XATO reset :', str(e)[:2500])
        errors.append(f'[reset] FAIL: {str(e)[:500]}')

print('\nO‘tdi:', len(results))
if errors:
    print('Xatolar:'); [print(' -', e) for e in errors]
    sys.exit(1)
