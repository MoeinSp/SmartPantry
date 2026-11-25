from decimal import Decimal

from app.modules.catalog.seed_data import BY_KEY
from app.modules.recipes.contracts import Recipe, RecipeLine

Line = tuple[str, str, bool]
RawRecipe = tuple[int, str, int, int, str, str, tuple[Line, ...]]

_RAW: tuple[RawRecipe, ...] = (
    (1, "املت گوجه فرنگی", 5, 10, "easy", "گوجه را با روغن تفت دهید. تخم‌مرغ و نمک را اضافه کنید و هم بزنید تا ببندد.", (
        ("egg", "2", False), ("tomato", "1", False), ("vegetable oil", "15", False), ("salt", "1", False), ("black pepper", "0.5", True),
    )),
    (2, "نیمرو", 2, 5, "easy", "روغن را داغ کنید، تخم‌مرغ را بشکنید و با نمک بپزید تا سفیده ببندد.", (
        ("egg", "2", False), ("vegetable oil", "10", False), ("salt", "1", False),
    )),
    (3, "تخم‌مرغ آب‌پز", 1, 10, "easy", "تخم‌مرغ را در آب بگذارید. بعد از جوش آمدن ده دقیقه بپزید و در آب سرد قرار دهید.", (
        ("egg", "2", False), ("water", "400", False),
    )),
    (4, "ماست و خیار", 10, 0, "easy", "خیار را رنده کنید، با ماست و نمک مخلوط کنید و نعناع بپاشید.", (
        ("yogurt", "200", False), ("cucumber", "1", False), ("dried mint", "1", False), ("salt", "1", False), ("shallot", "2", True),
    )),
    (5, "سالاد شیرازی", 15, 0, "easy", "گوجه، خیار و پیاز را ریز خرد کنید. با آبلیمو و نمک مخلوط کنید.", (
        ("tomato", "2", False), ("cucumber", "1", False), ("onion", "1", False), ("lemon juice", "15", False), ("salt", "1", False), ("dried mint", "0.5", True),
    )),
    (6, "سالاد کاهو", 10, 0, "easy", "کاهو، گوجه و خیار را خرد کنید و با روغن زیتون، آبلیمو و نمک سرو کنید.", (
        ("lettuce", "1", False), ("tomato", "1", False), ("cucumber", "1", False), ("olive oil", "10", False), ("lemon juice", "10", False), ("salt", "1", False),
    )),
    (7, "کوکو سبزی", 20, 25, "medium", "سبزی را با تخم‌مرغ، آرد و ادویه مخلوط کنید. در روغن از دو طرف سرخ کنید.", (
        ("stew herbs", "200", False), ("egg", "3", False), ("wheat flour", "30", False), ("vegetable oil", "40", False), ("salt", "2", False), ("turmeric", "1", False),
    )),
    (8, "کوکو سیب‌زمینی", 15, 20, "easy", "سیب‌زمینی پخته را له کنید، با تخم‌مرغ و ادویه مخلوط کنید و دو طرف آن را سرخ کنید.", (
        ("potato", "2", False), ("egg", "2", False), ("vegetable oil", "40", False), ("salt", "2", False), ("turmeric", "1", False),
    )),
    (9, "میرزا قاسمی", 20, 40, "medium", "بادمجان کبابی را با سیر و گوجه تفت دهید. تخم‌مرغ را اضافه کنید و هم بزنید.", (
        ("eggplant", "2", False), ("tomato", "2", False), ("garlic", "3", False), ("egg", "2", False), ("vegetable oil", "40", False), ("salt", "2", False), ("turmeric", "1", False),
    )),
    (10, "کشک بادمجان", 20, 35, "medium", "بادمجان سرخ‌شده را با سیر داغ و کشک مخلوط کنید. گردو و نعناع روی آن بریزید.", (
        ("eggplant", "2", False), ("kashk", "80", False), ("garlic", "3", False), ("onion", "1", False), ("vegetable oil", "30", False), ("walnut", "20", False), ("salt", "1", False), ("dried mint", "1", False),
    )),
    (11, "خوراک لوبیا سبز", 15, 40, "medium", "پیاز را تفت دهید، لوبیا و گوجه را اضافه کنید و با ادویه بپزید تا نرم شود.", (
        ("green beans", "300", False), ("tomato", "2", False), ("onion", "1", False), ("vegetable oil", "30", False), ("salt", "2", False), ("turmeric", "1", False),
    )),
    (12, "خوراک بامیه", 15, 35, "medium", "پیاز و بامیه را تفت دهید. گوجه و آبلیمو را اضافه کنید و آهسته بپزید.", (
        ("okra", "250", False), ("tomato", "2", False), ("onion", "1", False), ("vegetable oil", "25", False), ("salt", "2", False), ("lemon juice", "10", False),
    )),
    (13, "قورمه سبزی", 30, 120, "hard", "پیاز و گوشت را تفت دهید. سبزی سرخ‌شده، لوبیا و لیمو عمانی را اضافه کنید و آهسته بپزید.", (
        ("stew herbs", "300", False), ("lamb", "250", False), ("kidney beans", "80", False), ("dried lime", "2", False), ("onion", "1", False), ("vegetable oil", "40", False), ("salt", "3", False), ("turmeric", "2", False),
    )),
    (14, "قیمه", 25, 90, "medium", "پیاز و گوشت را با لپه و رب بپزید. لیمو عمانی را اضافه کنید و سیب‌زمینی سرخ‌شده را جدا سرو کنید.", (
        ("split pea", "150", False), ("ground beef", "200", False), ("potato", "2", False), ("onion", "1", False), ("tomato paste", "30", False), ("dried lime", "2", False), ("vegetable oil", "40", False), ("salt", "3", False), ("turmeric", "2", False),
    )),
    (15, "قیمه بادمجان", 30, 100, "medium", "قیمه را بپزید و بادمجان سرخ‌شده را نزدیک پایان پخت به آن اضافه کنید.", (
        ("split pea", "150", False), ("ground beef", "200", False), ("eggplant", "1", False), ("potato", "1", False), ("onion", "1", False), ("tomato paste", "30", False), ("dried lime", "2", False), ("vegetable oil", "50", False), ("salt", "3", False), ("turmeric", "2", False),
    )),
    (16, "خورشت آلو", 15, 80, "medium", "پیاز و گوشت را تفت دهید. آلو و کمی شکر را اضافه کنید و تا نرم شدن گوشت بپزید.", (
        ("dried plum", "8", False), ("lamb", "200", False), ("onion", "1", False), ("vegetable oil", "30", False), ("sugar", "10", False), ("salt", "2", False),
    )),
    (17, "خورشت فسنجان", 25, 120, "hard", "گردو را نرم کنید و با پیاز و مرغ بپزید. رب انار را اضافه کنید تا غلیظ و تیره شود.", (
        ("walnut", "150", False), ("pomegranate molasses", "60", False), ("chicken", "300", False), ("onion", "1", False), ("vegetable oil", "20", False), ("sugar", "15", False), ("salt", "2", False),
    )),
    (18, "زرشک پلو با مرغ", 30, 90, "medium", "برنج را آبکش کنید. مرغ را با پیاز و زعفران بپزید و زرشک را جدا تفت دهید.", (
        ("rice", "300", False), ("barberry", "30", False), ("chicken", "350", False), ("saffron", "0.2", False), ("vegetable oil", "40", False), ("onion", "1", False), ("salt", "3", False), ("sugar", "5", False),
    )),
    (19, "سبزی پلو با ماهی", 30, 80, "medium", "برنج را با سبزی پلو دم کنید. ماهی مزه‌دارشده را جدا سرخ کنید و با لیمو سرو کنید.", (
        ("rice", "300", False), ("rice herbs", "150", False), ("fish", "300", False), ("vegetable oil", "40", False), ("salt", "3", False), ("lemon", "1", False),
    )),
    (20, "لوبیا پلو", 25, 80, "medium", "لوبیا و گوشت را با پیاز بپزید، سپس با برنج آبکش‌شده دم کنید.", (
        ("rice", "300", False), ("green beans", "200", False), ("ground beef", "150", False), ("vegetable oil", "40", False), ("onion", "1", False), ("salt", "3", False), ("cinnamon", "1", False),
    )),
    (21, "عدس پلو", 20, 70, "medium", "عدس را جدا بپزید. با برنج، پیاز داغ و کشمش دم کنید.", (
        ("rice", "250", False), ("lentil", "100", False), ("raisin", "30", False), ("onion", "1", False), ("vegetable oil", "40", False), ("salt", "3", False),
    )),
    (22, "استانبولی پلو", 20, 75, "medium", "گوشت و سیب‌زمینی را با رب تفت دهید و با برنج و آب بپزید تا دم بکشد.", (
        ("rice", "300", False), ("tomato paste", "40", False), ("potato", "2", False), ("ground beef", "150", False), ("onion", "1", False), ("vegetable oil", "40", False), ("salt", "3", False), ("turmeric", "2", False),
    )),
    (23, "کته", 5, 45, "easy", "برنج، آب، روغن و نمک را با هم بپزید تا آب کشیده شود و برنج دم بکشد.", (
        ("rice", "250", False), ("vegetable oil", "30", False), ("salt", "2", False), ("water", "400", False),
    )),
    (24, "آبگوشت", 20, 150, "hard", "گوشت، نخود، پیاز و گوجه را با آب و ادویه چند ساعت آهسته بپزید. سیب‌زمینی را نزدیک پایان اضافه کنید.", (
        ("lamb", "300", False), ("chickpea", "80", False), ("potato", "2", False), ("onion", "1", False), ("tomato", "2", False), ("salt", "3", False), ("turmeric", "2", False), ("bay leaf", "1", True),
    )),
    (25, "کباب تابه‌ای", 15, 25, "medium", "گوشت را با پیاز رنده‌شده و نمک ورز دهید. در تابه از هر دو طرف کباب کنید.", (
        ("ground beef", "300", False), ("onion", "1", False), ("salt", "3", False), ("black pepper", "1", False), ("vegetable oil", "20", False),
    )),
    (26, "کتلت گوشت", 25, 30, "medium", "گوشت، سیب‌زمینی و پیاز رنده‌شده را با تخم‌مرغ مخلوط کنید و در روغن سرخ کنید.", (
        ("ground beef", "250", False), ("potato", "2", False), ("onion", "1", False), ("egg", "1", False), ("salt", "2", False), ("turmeric", "1", False), ("vegetable oil", "50", False),
    )),
    (27, "کتلت سیب‌زمینی", 20, 25, "easy", "سیب‌زمینی پخته را با پیاز، تخم‌مرغ و ادویه مخلوط کنید و سرخ کنید.", (
        ("potato", "3", False), ("egg", "1", False), ("onion", "1", False), ("salt", "2", False), ("turmeric", "1", False), ("vegetable oil", "40", False),
    )),
    (28, "جوجه کباب", 20, 25, "medium", "مرغ را با پیاز، آبلیمو، نمک و زعفران مزه دار کنید و سپس کباب کنید.", (
        ("chicken", "400", False), ("onion", "1", False), ("lemon juice", "30", False), ("saffron", "0.2", False), ("vegetable oil", "20", False), ("salt", "3", False),
    )),
    (29, "مرغ سرخ‌کرده", 10, 30, "easy", "تکه‌های مرغ را با نمک و زردچوبه بپوشانید و در روغن طلایی کنید.", (
        ("chicken", "400", False), ("vegetable oil", "50", False), ("turmeric", "2", False), ("salt", "3", False),
    )),
    (30, "مرغ و قارچ", 15, 35, "medium", "پیاز و مرغ را تفت دهید. قارچ را اضافه کنید و تا نرم شدن بپزید.", (
        ("chicken", "300", False), ("mushroom", "150", False), ("onion", "1", False), ("vegetable oil", "25", False), ("salt", "2", False), ("black pepper", "1", False),
    )),
    (31, "ماهی سرخ‌کرده", 10, 20, "easy", "ماهی را نمک بزنید، به آرد آغشته کنید و در روغن داغ سرخ کنید. با لیمو سرو کنید.", (
        ("fish", "300", False), ("wheat flour", "40", False), ("vegetable oil", "50", False), ("salt", "2", False), ("lemon", "1", False), ("turmeric", "1", False),
    )),
    (32, "میگو سوخاری", 15, 15, "easy", "میگو را به تخم‌مرغ و آرد آغشته کنید و در روغن داغ کوتاه سرخ کنید.", (
        ("shrimp", "250", False), ("wheat flour", "50", False), ("egg", "1", False), ("vegetable oil", "80", False), ("salt", "2", False),
    )),
    (33, "ماکارونی با گوشت", 15, 35, "medium", "پیاز و گوشت را با گوجه و رب بپزید. ماکارونی آبکش‌شده را با سس مخلوط کنید.", (
        ("pasta", "200", False), ("ground beef", "150", False), ("tomato", "2", False), ("onion", "1", False), ("tomato paste", "20", False), ("vegetable oil", "20", False), ("salt", "2", False),
    )),
    (34, "لازانیا", 25, 40, "medium", "لایه‌های ماکارونی، سس گوشت و پنیر را بچینید و در فر یا تابه بپزید.", (
        ("pasta", "200", False), ("ground beef", "200", False), ("tomato paste", "40", False), ("mozzarella", "100", False), ("onion", "1", False), ("vegetable oil", "20", False), ("salt", "2", False),
    )),
    (35, "سوپ جو", 15, 50, "easy", "پیاز و مرغ را تفت دهید. جو، هویج و آب را اضافه کنید و بپزید تا جو نرم شود.", (
        ("pearled barley", "80", False), ("carrot", "1", False), ("chicken", "150", False), ("onion", "1", False), ("salt", "2", False), ("water", "800", False),
    )),
    (36, "سوپ قارچ", 10, 30, "easy", "پیاز و قارچ را با کره تفت دهید. آرد، شیر و آب را اضافه کنید و غلیظ کنید.", (
        ("mushroom", "200", False), ("onion", "1", False), ("milk", "200", False), ("butter", "15", False), ("wheat flour", "15", False), ("salt", "2", False), ("water", "400", False),
    )),
    (37, "آش رشته", 30, 70, "hard", "حبوبات پخته، سبزی و رشته را در آب بپزید. با پیاز داغ، نعناع و کشک سرو کنید.", (
        ("pasta", "100", False), ("chickpea", "40", False), ("kidney beans", "40", False), ("lentil", "40", False), ("stew herbs", "150", False), ("kashk", "60", False), ("onion", "1", False), ("vegetable oil", "30", False), ("salt", "2", False), ("dried mint", "2", False),
    )),
    (38, "آش جو", 15, 60, "medium", "جو را با سبزی و آب بپزید. در پایان کشک و پیاز داغ اضافه کنید.", (
        ("pearled barley", "100", False), ("stew herbs", "100", False), ("kashk", "50", False), ("onion", "1", False), ("vegetable oil", "20", False), ("salt", "2", False),
    )),
    (39, "حلیم", 15, 120, "hard", "جو و گوشت را با آب زیاد بپزید تا کاملا له شود. با دارچین و روغن داغ سرو کنید.", (
        ("pearled barley", "150", False), ("ground beef", "150", False), ("cinnamon", "2", False), ("sugar", "20", False), ("salt", "2", False), ("vegetable oil", "20", False), ("water", "700", False),
    )),
    (40, "شله زرد", 10, 60, "medium", "برنج را با آب زیاد بپزید. شکر، کره و زعفران را اضافه کنید و با دارچین و بادام سرو کنید.", (
        ("rice", "80", False), ("sugar", "150", False), ("saffron", "0.3", False), ("almond", "20", False), ("cinnamon", "1", False), ("water", "700", False), ("butter", "20", False), ("cardamom", "0.5", True),
    )),
    (41, "شیربرنج", 5, 40, "easy", "برنج را با شیر بپزید تا غلیظ شود. شکر را نزدیک پایان اضافه کنید.", (
        ("rice", "80", False), ("milk", "500", False), ("sugar", "40", False),
    )),
    (42, "فرنی", 5, 20, "easy", "آرد را با کمی شیر سرد حل کنید. بقیه شیر را اضافه کنید و هم بزنید تا غلیظ شود، بعد شکر بریزید.", (
        ("wheat flour", "40", False), ("milk", "400", False), ("sugar", "30", False), ("butter", "10", False),
    )),
    (43, "حلوا", 10, 25, "medium", "آرد را در کره تفت دهید تا بوی خام ندهد. شربت شکر و زعفران را اضافه کنید و هم بزنید.", (
        ("wheat flour", "150", False), ("butter", "80", False), ("sugar", "100", False), ("saffron", "0.2", False), ("water", "80", False),
    )),
    (44, "یتیمچه", 20, 40, "medium", "پیاز، بادمجان، کدو، سیب‌زمینی و گوجه را با روغن و ادویه آهسته بپزید.", (
        ("eggplant", "1", False), ("tomato", "2", False), ("potato", "1", False), ("onion", "1", False), ("zucchini", "1", False), ("vegetable oil", "40", False), ("salt", "2", False), ("turmeric", "1", False),
    )),
    (45, "دلمه کلم", 40, 70, "hard", "مخلوط برنج، گوشت و سبزی را در برگ کلم بپیچید و با کمی آب و روغن بپزید.", (
        ("cabbage", "1", False), ("rice", "100", False), ("ground beef", "150", False), ("rice herbs", "50", False), ("onion", "1", False), ("vegetable oil", "30", False), ("salt", "2", False), ("turmeric", "1", False),
    )),
    (46, "فلافل", 20, 15, "easy", "نخود پخته را با پیاز، سیر، جعفری و زیره بکوبید. گلوله کنید و در روغن سرخ کنید.", (
        ("chickpea", "200", False), ("onion", "1", False), ("garlic", "2", False), ("parsley", "30", False), ("cumin", "2", False), ("salt", "2", False), ("vegetable oil", "80", False),
    )),
    (47, "بورانی اسفناج", 15, 15, "easy", "اسفناج را با سیر تفت دهید، سرد کنید و با ماست و نمک مخلوط کنید.", (
        ("spinach", "250", False), ("yogurt", "200", False), ("garlic", "2", False), ("salt", "1", False), ("vegetable oil", "15", False),
    )),
    (48, "بورانی بادمجان", 15, 25, "easy", "بادمجان را بپزید و له کنید. با ماست، سیر و نعناع مخلوط کنید.", (
        ("eggplant", "2", False), ("yogurt", "200", False), ("garlic", "2", False), ("salt", "1", False), ("vegetable oil", "30", False), ("dried mint", "1", False),
    )),
    (49, "سالاد الویه", 25, 25, "medium", "سیب‌زمینی، مرغ و تخم‌مرغ پخته را خرد کنید و با خیارشور، نخود فرنگی و مایونز مخلوط کنید.", (
        ("potato", "2", False), ("chicken", "150", False), ("egg", "2", False), ("pickle", "2", False), ("mayonnaise", "80", False), ("green pea", "80", False), ("salt", "2", False),
    )),
    (50, "عدسی", 10, 45, "easy", "عدس را با پیاز داغ، سیب‌زمینی و ادویه بپزید تا کاملا نرم شود.", (
        ("lentil", "200", False), ("onion", "1", False), ("potato", "1", False), ("vegetable oil", "20", False), ("salt", "2", False), ("turmeric", "1", False), ("chili", "0.5", True),
    )),
)


def _line(key: str, qty: str, optional: bool) -> RecipeLine:
    ingredient = BY_KEY[key]
    return RecipeLine(ingredient.ingredient_id, Decimal(qty), optional)


def load_recipes() -> tuple[Recipe, ...]:
    recipes: list[Recipe] = []
    for recipe_id, title, prep, cook, difficulty, instructions, lines in _RAW:
        recipes.append(
            Recipe(
                recipe_id=recipe_id,
                title=title,
                prep_time_min=prep,
                cook_time_min=cook,
                difficulty=difficulty,
                instructions=instructions,
                lines=tuple(_line(key, qty, optional) for key, qty, optional in lines),
            )
        )
    return tuple(recipes)


RECIPES: tuple[Recipe, ...] = load_recipes()
BY_ID: dict[int, Recipe] = {recipe.recipe_id: recipe for recipe in RECIPES}
