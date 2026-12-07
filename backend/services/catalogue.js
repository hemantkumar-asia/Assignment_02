exports.GLOBAL_PRODUCT_CATALOGUE = exports.GLOBAL_MERCHANT_DEFINITIONS = exports.GLOBAL_CATEGORY_CATALOGUE = void 0;
/**
 * Phase 1: Global Category Catalogue (15 top-level categories + Income parent for backward compatibility).
 * Existing parent/child slugs ('food', 'food-groceries', 'transportation-fuel', etc.) are preserved
 * so existing rules, classifications, and fixtures remain 100% compatible.
 */
exports.GLOBAL_CATEGORY_CATALOGUE = [
    {
        slug: 'food',
        name: 'Food & Dining',
        events: ['EXPENSE'],
        children: [
            { slug: 'food-restaurants', name: 'Restaurants' },
            { slug: 'food-groceries', name: 'Groceries' },
            { slug: 'food-delivery', name: 'Food delivery' },
            { slug: 'food-cafes', name: 'Cafes & Coffee' },
        ],
    },
    {
        slug: 'transportation',
        name: 'Transportation',
        events: ['EXPENSE'],
        children: [
            { slug: 'transportation-taxi', name: 'Taxi' },
            { slug: 'transportation-fuel', name: 'Fuel' },
            { slug: 'transportation-public-transport', name: 'Public transport' },
            { slug: 'transportation-vehicle-maintenance', name: 'Vehicle Maintenance' },
        ],
    },
    {
        slug: 'shopping',
        name: 'Shopping',
        events: ['EXPENSE'],
        children: [
            { slug: 'shopping-electronics', name: 'Electronics' },
            { slug: 'shopping-clothing', name: 'Clothing' },
            { slug: 'shopping-home-kitchen', name: 'Home & Kitchen' },
            { slug: 'shopping-general', name: 'General shopping' },
        ],
    },
    {
        slug: 'healthcare',
        name: 'Healthcare',
        events: ['EXPENSE'],
        children: [
            { slug: 'healthcare-pharmacy', name: 'Pharmacy & Medicines' },
            { slug: 'healthcare-hospital', name: 'Hospital & Clinic' },
            { slug: 'healthcare-diagnostics', name: 'Diagnostics & Labs' },
        ],
    },
    {
        slug: 'entertainment',
        name: 'Entertainment',
        events: ['EXPENSE'],
        children: [
            { slug: 'entertainment-streaming', name: 'Streaming' },
            { slug: 'entertainment-games', name: 'Games' },
            { slug: 'entertainment-events', name: 'Movies & Events' },
            { slug: 'entertainment-apps-subscriptions', name: 'Subscriptions & Digital Apps' },
        ],
    },
    {
        slug: 'utilities',
        name: 'Utilities & Bills',
        events: ['EXPENSE'],
        children: [
            { slug: 'utilities-electricity', name: 'Electricity' },
            { slug: 'utilities-internet', name: 'Internet' },
            { slug: 'utilities-mobile', name: 'Mobile' },
            { slug: 'utilities-water-gas', name: 'Water & Gas' },
        ],
    },
    {
        slug: 'housing',
        name: 'Rent & Housing',
        events: ['EXPENSE'],
        children: [
            { slug: 'housing-rent', name: 'Rent' },
            { slug: 'housing-maintenance', name: 'Maintenance' },
        ],
    },
    {
        slug: 'education',
        name: 'Education',
        events: ['EXPENSE'],
        children: [
            { slug: 'education-tuition', name: 'Tuition & Fees' },
            { slug: 'education-books-courses', name: 'Books & Courses' },
        ],
    },
    {
        slug: 'personal-care',
        name: 'Personal Care',
        events: ['EXPENSE'],
        children: [
            { slug: 'personal-care-salon', name: 'Salon & Grooming' },
            { slug: 'personal-care-fitness', name: 'Fitness & Gym' },
        ],
    },
    {
        slug: 'financial-charges',
        name: 'Financial Charges',
        events: ['EXPENSE'],
        children: [
            { slug: 'financial-bank-fees', name: 'Bank & Card Fees' },
            { slug: 'financial-interest-charges', name: 'Interest & Late Fees' },
        ],
    },
    {
        slug: 'travel',
        name: 'Travel',
        events: ['EXPENSE'],
        children: [
            { slug: 'travel-flights', name: 'Flights' },
            { slug: 'travel-hotels', name: 'Hotels & Stays' },
            { slug: 'travel-rail-bus', name: 'Rail & Bus Travel' },
        ],
    },
    {
        slug: 'insurance',
        name: 'Insurance',
        events: ['EXPENSE'],
        children: [
            { slug: 'insurance-health', name: 'Health Insurance' },
            { slug: 'insurance-life-vehicle', name: 'Life & Vehicle Insurance' },
        ],
    },
    {
        slug: 'business-expenses',
        name: 'Business Expenses',
        events: ['EXPENSE'],
        children: [
            { slug: 'business-software', name: 'Software & Cloud' },
            { slug: 'business-supplies', name: 'Office & Supplies' },
        ],
    },
    {
        slug: 'investments',
        name: 'Investments & Wealth',
        events: ['EXPENSE', 'INCOME'],
        children: [
            { slug: 'investments-mutual-funds', name: 'Mutual Funds & SIP' },
            { slug: 'investments-stocks-fd', name: 'Stocks, FD & Savings' },
        ],
    },
    {
        slug: 'taxes-fees',
        name: 'Taxes & Govt Fees',
        events: ['EXPENSE'],
        children: [
            { slug: 'taxes-income-gst', name: 'Income Tax & GST' },
            { slug: 'taxes-tolls-challans', name: 'Tolls, FASTag & Govt Fees' },
        ],
    },
    {
        slug: 'transfers',
        name: 'Transfers',
        events: ['INTERNAL_TRANSFER', 'CREDIT_CARD_SETTLEMENT'],
        children: [
            { slug: 'transfers-internal', name: 'Internal Account Transfer' },
            { slug: 'transfers-wallet', name: 'Wallet & UPI Settlement' },
            {
                slug: 'transfers-p2p',
                name: 'Family & Friends (P2P)',
                events: ['INTERNAL_TRANSFER', 'CREDIT_CARD_SETTLEMENT', 'EXPENSE', 'INCOME', 'UNKNOWN'],
            },
            {
                slug: 'transfers-loan-repayment',
                name: 'Personal Loans & Repayments',
                events: ['LOAN_RECEIVED', 'LOAN_REPAYMENT', 'INTERNAL_TRANSFER', 'EXPENSE', 'UNKNOWN'],
            },
        ],
    },
    {
        slug: 'other',
        name: 'Other',
        events: ['EXPENSE', 'INCOME', 'UNKNOWN'],
        children: [{ slug: 'other-miscellaneous', name: 'Miscellaneous' }],
    },
    {
        slug: 'income',
        name: 'Income',
        events: ['INCOME', 'REIMBURSEMENT'],
        children: [
            { slug: 'income-salary', name: 'Salary' },
            { slug: 'income-freelance', name: 'Freelance' },
            { slug: 'income-business', name: 'Business income' },
            {
                slug: 'income-p2p-repayment',
                name: 'Family Support & Repayments Received',
                events: ['INCOME', 'REIMBURSEMENT', 'INTERNAL_TRANSFER'],
            },
            {
                slug: 'income-cashback-rewards',
                name: 'Cashback, Rewards & Interest',
                events: ['INCOME', 'REFUND'],
            },
        ],
    },
];
exports.GLOBAL_MERCHANT_DEFINITIONS = [
    {
        canonicalName: 'Swiggy',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'SWIGGY', normalized: 'SWIGGY', matchType: 'EXACT' },
            { raw: 'SWIGGY INSTAMART', normalized: 'SWIGGY INSTAMART', matchType: 'NORMALIZED' },
            { raw: 'SWIGGY BANGALORE', normalized: 'SWIGGY BANGALORE', matchType: 'NORMALIZED' },
            { raw: 'BUNDL TECHNOLOGIES', normalized: 'BUNDL TECHNOLOGIES', matchType: 'NORMALIZED' },
            { raw: 'swiggy@axisbank', normalized: 'swiggy@axisbank', matchType: 'VPA' },
            { raw: 'swiggy@ybl', normalized: 'swiggy@ybl', matchType: 'VPA' },
            { raw: 'swiggy@icici', normalized: 'swiggy@icici', matchType: 'VPA' },
            { raw: 'swiggy@okaxis', normalized: 'swiggy@okaxis', matchType: 'VPA' },
            {
                raw: '\\bSWIGGY(?:\\d+|[.*_-]|$)|^swiggy[a-z0-9._-]*@',
                normalized: 'SWIGGY PATTERN',
                matchType: 'PATTERN',
            },
        ],
        defaultCategorySlug: 'food-delivery',
    },
    {
        canonicalName: 'Zomato',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'ZOMATO', normalized: 'ZOMATO', matchType: 'EXACT' },
            { raw: 'ZOMATO LIMITED', normalized: 'ZOMATO LIMITED', matchType: 'NORMALIZED' },
            { raw: 'ZOMATO ORDER', normalized: 'ZOMATO ORDER', matchType: 'NORMALIZED' },
            { raw: 'ZOMATO MEDIA', normalized: 'ZOMATO MEDIA', matchType: 'NORMALIZED' },
            { raw: 'zomato@hdfcbank', normalized: 'zomato@hdfcbank', matchType: 'VPA' },
            { raw: 'zomato@icici', normalized: 'zomato@icici', matchType: 'VPA' },
            { raw: 'zomato@ybl', normalized: 'zomato@ybl', matchType: 'VPA' },
            {
                raw: '\\bZOMATO(?:\\d+|[.*_-]|$)|^zomato[a-z0-9._-]*@',
                normalized: 'ZOMATO PATTERN',
                matchType: 'PATTERN',
            },
        ],
        defaultCategorySlug: 'food-delivery',
    },
    {
        canonicalName: 'Uber',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'UBER', normalized: 'UBER', matchType: 'EXACT' },
            { raw: 'UBER INDIA', normalized: 'UBER INDIA', matchType: 'NORMALIZED' },
            { raw: 'UBER TRIP', normalized: 'UBER TRIP', matchType: 'NORMALIZED' },
            { raw: 'UBER INDIA SYSTEMS', normalized: 'UBER INDIA SYSTEMS', matchType: 'NORMALIZED' },
            { raw: 'uber@axisbank', normalized: 'uber@axisbank', matchType: 'VPA' },
            { raw: 'uber@hdfcbank', normalized: 'uber@hdfcbank', matchType: 'VPA' },
            { raw: 'uber@okaxis', normalized: 'uber@okaxis', matchType: 'VPA' },
            {
                raw: '\\bUBER(?:\\d+|\\s*(?:INDIA|TRIP|RIDES|CAB|BV))(?!\\s*EATS)|^uber[a-z0-9._-]*@',
                normalized: 'UBER PATTERN',
                matchType: 'PATTERN',
            },
        ],
        defaultCategorySlug: 'transportation-taxi',
    },
    {
        // Amazon intentionally has NO defaultCategorySlug: generic Amazon != known product!
        canonicalName: 'Amazon',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'AMAZON', normalized: 'AMAZON', matchType: 'EXACT' },
            { raw: 'AMAZON PAY INDIA', normalized: 'AMAZON PAY INDIA', matchType: 'NORMALIZED' },
            { raw: 'AMAZON IN', normalized: 'AMAZON IN', matchType: 'NORMALIZED' },
            { raw: 'AMAZON RETAIL', normalized: 'AMAZON RETAIL', matchType: 'NORMALIZED' },
            { raw: 'amazon@apl', normalized: 'amazon@apl', matchType: 'VPA' },
        ],
    },
    {
        // Indian Oil offers Petrol, Diesel (Transportation -> Fuel) AND Lubricants (Vehicle Maintenance)
        canonicalName: 'Indian Oil',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'INDIAN OIL', normalized: 'INDIAN OIL', matchType: 'EXACT' },
            { raw: 'INDIANOIL', normalized: 'INDIANOIL', matchType: 'EXACT' },
            { raw: 'INDIAN OIL CORP', normalized: 'INDIAN OIL CORP', matchType: 'NORMALIZED' },
            { raw: 'IOCL', normalized: 'IOCL', matchType: 'NORMALIZED' },
            { raw: 'indianoil@sbi', normalized: 'indianoil@sbi', matchType: 'VPA' },
        ],
    },
    {
        canonicalName: 'Netflix',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'NETFLIX', normalized: 'NETFLIX', matchType: 'EXACT' },
            { raw: 'NETFLIX COM', normalized: 'NETFLIX COM', matchType: 'NORMALIZED' },
            { raw: 'NETFLIX ENTERTAINMENT', normalized: 'NETFLIX ENTERTAINMENT', matchType: 'NORMALIZED' },
            { raw: 'NETFLIX INDIA', normalized: 'NETFLIX INDIA', matchType: 'NORMALIZED' },
            { raw: 'netflix@icici', normalized: 'netflix@icici', matchType: 'VPA' },
            { raw: 'netflix@hdfcbank', normalized: 'netflix@hdfcbank', matchType: 'VPA' },
            {
                raw: '\\bNETFLIX(?:\\d+|[.*_-]|$)|^netflix[a-z0-9._-]*@',
                normalized: 'NETFLIX PATTERN',
                matchType: 'PATTERN',
            },
        ],
        defaultCategorySlug: 'entertainment-streaming',
    },
    {
        // Distinct merchant entity so "Google Play" does not fuzzy-collide with "Google Pay"
        canonicalName: 'Google Play',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'GOOGLE PLAY', normalized: 'GOOGLE PLAY', matchType: 'EXACT' },
            { raw: 'GOOGLE PLAY APPS', normalized: 'GOOGLE PLAY APPS', matchType: 'NORMALIZED' },
            { raw: 'GOOGLEPLAY', normalized: 'GOOGLEPLAY', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'IRCTC',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'IRCTC', normalized: 'IRCTC', matchType: 'EXACT' },
            { raw: 'IRCTC RAIL APP', normalized: 'IRCTC RAIL APP', matchType: 'NORMALIZED' },
            { raw: 'IRCTC APP UPI', normalized: 'IRCTC APP UPI', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'Apollo Pharmacy',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'APOLLO PHARMACY', normalized: 'APOLLO PHARMACY', matchType: 'EXACT' },
            { raw: 'APOLLOPHARMACY', normalized: 'APOLLOPHARMACY', matchType: 'NORMALIZED' },
            { raw: 'APOLLO HOSPITAL', normalized: 'APOLLO HOSPITAL', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'BESCOM',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'BESCOM', normalized: 'BESCOM', matchType: 'EXACT' },
            { raw: 'BESCOM ELECTRICITY', normalized: 'BESCOM ELECTRICITY', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'Airtel',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'AIRTEL', normalized: 'AIRTEL', matchType: 'EXACT' },
            { raw: 'BHARTI AIRTEL', normalized: 'BHARTI AIRTEL', matchType: 'NORMALIZED' },
            { raw: 'AIRTEL POSTPAID', normalized: 'AIRTEL POSTPAID', matchType: 'NORMALIZED' },
            { raw: 'AIRTEL XSTREAM', normalized: 'AIRTEL XSTREAM', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'MakeMyTrip',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'MAKEMYTRIP', normalized: 'MAKEMYTRIP', matchType: 'EXACT' },
            { raw: 'MAKEMYTRIP INDIA', normalized: 'MAKEMYTRIP INDIA', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'BookMyShow',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'BOOKMYSHOW', normalized: 'BOOKMYSHOW', matchType: 'EXACT' },
            { raw: 'BIGTREE ENTERTAINMENT', normalized: 'BIGTREE ENTERTAINMENT', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'BigBasket',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'BIGBASKET', normalized: 'BIGBASKET', matchType: 'EXACT' },
            { raw: 'BB DAILY', normalized: 'BB DAILY', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'Cult.fit',
        entityType: 'MERCHANT',
        aliases: [
            { raw: 'CULTFIT', normalized: 'CULTFIT', matchType: 'EXACT' },
            { raw: 'CULT FIT', normalized: 'CULT FIT', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'HDFC Bank',
        entityType: 'BANK',
        aliases: [
            { raw: 'HDFC BANK', normalized: 'HDFC BANK', matchType: 'EXACT' },
            { raw: 'HDFC', normalized: 'HDFC', matchType: 'NORMALIZED' },
        ],
    },
    {
        canonicalName: 'Google Pay',
        entityType: 'PAYMENT_PROVIDER',
        aliases: [
            { raw: 'GPAY', normalized: 'GPAY', matchType: 'EXACT' },
            { raw: 'GOOGLE PAY', normalized: 'GOOGLE PAY', matchType: 'NORMALIZED' },
        ],
    },
];
/**
 * Phase 2: Global Product & Service Intelligence Catalogue
 */
exports.GLOBAL_PRODUCT_CATALOGUE = [
    // Indian Oil multi-product tree
    {
        slug: 'fuel-petrol',
        name: 'Petrol Fuel',
        keywords: ['PETROL', 'MOTOR SPIRIT', 'UNLEADED', 'FUEL PUMP'],
        merchants: [{ merchantName: 'Indian Oil', strength: '0.9000', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'transportation-fuel', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'fuel-diesel',
        name: 'Diesel Fuel',
        keywords: ['DIESEL', 'HSD FUEL', 'AUTO DIESEL'],
        merchants: [{ merchantName: 'Indian Oil', strength: '0.9000', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'transportation-fuel', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'auto-lubricants',
        name: 'Vehicle Lubricants & Engine Oil',
        keywords: ['LUBRICANT', 'LUBRICANTS', 'SERVO OIL', 'ENGINE OIL', 'GREASE', 'VEHICLE SERVICE'],
        merchants: [{ merchantName: 'Indian Oil', strength: '0.7500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [
            { categorySlug: 'transportation-vehicle-maintenance', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' },
        ],
    },
    // Amazon multi-category products
    {
        slug: 'consumer-electronics',
        name: 'Electronics & Gadgets',
        keywords: [
            'ELECTRONICS',
            'LAPTOP',
            'HEADPHONES',
            'EARBUDS',
            'SMARTPHONE',
            'MONITOR',
            'SSD',
            'CHARGER',
            'CAMERA',
            'KEYBOARD',
        ],
        merchants: [{ merchantName: 'Amazon', strength: '0.8500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'shopping-electronics', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'apparel-clothing',
        name: 'Clothing & Footwear',
        keywords: ['CLOTHING', 'APPAREL', 'SHIRT', 'JEANS', 'SHOES', 'SNEAKERS', 'KURTA', 'JACKET', 'FASHION'],
        merchants: [{ merchantName: 'Amazon', strength: '0.8500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'shopping-clothing', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'household-groceries',
        name: 'Groceries & Fresh Produce',
        keywords: [
            'GROCERY',
            'GROCERIES',
            'AMAZON FRESH',
            'VEGETABLES',
            'FRUITS',
            'DAIRY',
            'SUPERMARKET',
            'PROVISIONS',
        ],
        merchants: [
            { merchantName: 'Amazon', strength: '0.8000', evidenceSource: 'MERCHANT_OFFERING' },
            { merchantName: 'BigBasket', strength: '0.9500', evidenceSource: 'MERCHANT_OFFERING' },
            { merchantName: 'Swiggy', strength: '0.5000', evidenceSource: 'MERCHANT_OFFERING' },
        ],
        categories: [{ categorySlug: 'food-groceries', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'home-and-kitchen',
        name: 'Home & Kitchen Appliances',
        keywords: ['HOME KITCHEN', 'HOME & KITCHEN', 'COOKWARE', 'BLENDER', 'MIXER', 'FURNITURE', 'BEDSHEET', 'UTENSILS'],
        merchants: [{ merchantName: 'Amazon', strength: '0.8500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'shopping-home-kitchen', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    // Food & Dining
    {
        slug: 'online-food-delivery',
        name: 'Online Food Delivery',
        keywords: ['FOOD DELIVERY', 'MEAL ORDER', 'DINNER ORDER', 'LUNCH ORDER'],
        merchants: [
            { merchantName: 'Swiggy', strength: '0.9000', evidenceSource: 'MERCHANT_OFFERING' },
            { merchantName: 'Zomato', strength: '0.9500', evidenceSource: 'MERCHANT_OFFERING' },
        ],
        categories: [{ categorySlug: 'food-delivery', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'restaurant-dining',
        name: 'Restaurant & Cafe Dining',
        keywords: ['RESTAURANT', 'BISTRO', 'CAFE', 'BAKERY', 'ESPRESSO'],
        merchants: [{ merchantName: 'Zomato', strength: '0.6000', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'food-restaurants', strength: '0.9200', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    // Healthcare
    {
        slug: 'pharmacy-medicines',
        name: 'Pharmacy & Prescription Medicines',
        keywords: ['PHARMACY', 'MEDICINE', 'MEDICINES', 'TABLETS', 'CHEMIST', 'MEDPLUS'],
        merchants: [{ merchantName: 'Apollo Pharmacy', strength: '0.9000', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'healthcare-pharmacy', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'hospital-clinical-care',
        name: 'Hospital & Doctor Consultation',
        keywords: ['HOSPITAL', 'CLINIC', 'CONSULTATION', 'DENTAL'],
        merchants: [{ merchantName: 'Apollo Pharmacy', strength: '0.5000', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'healthcare-hospital', strength: '0.9400', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'lab-diagnostics',
        name: 'Diagnostics & Pathology Labs',
        keywords: ['DIAGNOSTICS', 'PATHOLOGY', 'BLOOD TEST', 'LAB TEST', 'MRI SCAN'],
        merchants: [],
        categories: [{ categorySlug: 'healthcare-diagnostics', strength: '0.9400', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    // Utilities & Bills
    {
        slug: 'electricity-utility',
        name: 'Electricity Utility Bill',
        keywords: ['ELECTRICITY', 'POWER BILL', 'BESCOM', 'MSEDCL', 'TATA POWER'],
        merchants: [{ merchantName: 'BESCOM', strength: '0.9500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'utilities-electricity', strength: '0.9600', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'broadband-fiber',
        name: 'Broadband & Fiber Internet',
        keywords: ['BROADBAND', 'FIBER', 'WIFI BILL', 'INTERNET BILL', 'XSTREAM', 'ACT FIBERNET'],
        merchants: [{ merchantName: 'Airtel', strength: '0.6500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'utilities-internet', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'mobile-telecom',
        name: 'Mobile Recharge & Postpaid',
        keywords: ['MOBILE RECHARGE', 'POSTPAID', 'PREPAID RECHARGE', 'AIRTEL POSTPAID'],
        merchants: [{ merchantName: 'Airtel', strength: '0.7500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'utilities-mobile', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    // Entertainment & Travel
    {
        slug: 'ott-streaming',
        name: 'OTT Streaming Subscription',
        keywords: ['STREAMING', 'OTT SUBSCRIPTION', 'SPOTIFY', 'PRIME VIDEO', 'HOTSTAR'],
        merchants: [{ merchantName: 'Netflix', strength: '0.9500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'entertainment-streaming', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'cinema-events',
        name: 'Cinema & Event Tickets',
        keywords: ['MOVIE TICKET', 'CINEMA', 'BOOKMYSHOW', 'CONCERT', 'MULTIPLEX', 'PVR'],
        merchants: [{ merchantName: 'BookMyShow', strength: '0.9500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'entertainment-events', strength: '0.9400', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'flight-tickets',
        name: 'Flight Bookings',
        keywords: ['FLIGHT', 'AIRLINE', 'INDIGO AIR', 'AIR INDIA', 'AIRFARE'],
        merchants: [{ merchantName: 'MakeMyTrip', strength: '0.7000', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'travel-flights', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'hotel-stays',
        name: 'Hotel & Resort Stays',
        keywords: ['HOTEL', 'RESORT', 'STAY BOOKING', 'ACCOMMODATION'],
        merchants: [{ merchantName: 'MakeMyTrip', strength: '0.6500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'travel-hotels', strength: '0.9400', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'railway-tickets',
        name: 'Railway & Metro Bookings',
        keywords: ['IRCTC', 'RAIL APP', 'RAILWAY', 'INDIAN RAIL', 'PNR'],
        merchants: [{ merchantName: 'IRCTC', strength: '0.9500', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'travel-rail-bus', strength: '0.9600', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    // Personal Care, Education, Financial Charges, Insurance, Housing, Business
    {
        slug: 'fitness-membership',
        name: 'Gym & Fitness Membership',
        keywords: ['FITNESS', 'GYM MEMBERSHIP', 'CULTFIT', 'WORKOUT'],
        merchants: [{ merchantName: 'Cult.fit', strength: '0.9200', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [{ categorySlug: 'personal-care-fitness', strength: '0.9400', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'education-courses',
        name: 'Courses, Tuition & Books',
        keywords: ['TUITION', 'SCHOOL FEE', 'COLLEGE FEE', 'UDEMY', 'COURSERA', 'TEXTBOOK'],
        merchants: [],
        categories: [{ categorySlug: 'education-books-courses', strength: '0.9200', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'bank-charges',
        name: 'Bank & Convenience Charges',
        keywords: ['ANNUAL FEE', 'CONVENIENCE FEE', 'LATE FEE', 'BANK CHARGES', 'FOREX MARKUP'],
        merchants: [],
        categories: [{ categorySlug: 'financial-bank-fees', strength: '0.9400', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'insurance-premiums',
        name: 'Health, Term & Motor Insurance',
        keywords: ['INSURANCE PREMIUM', 'HEALTH INSURANCE', 'TERM PLAN', 'MOTOR INSURANCE'],
        merchants: [],
        categories: [{ categorySlug: 'insurance-health', strength: '0.9200', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'housing-rent',
        name: 'Residential Rent Payment',
        keywords: ['HOUSE RENT', 'MONTHLY RENT', 'APARTMENT RENT'],
        merchants: [],
        categories: [{ categorySlug: 'housing-rent', strength: '0.9500', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
    {
        slug: 'digital-apps-subscriptions',
        name: 'App Store & Digital Subscriptions',
        keywords: ['GOOGLE PLAY', 'APPLE APP STORE', 'PLAY STORE', 'APP PURCHASE', 'IN-APP'],
        merchants: [{ merchantName: 'Google Play', strength: '0.8800', evidenceSource: 'MERCHANT_OFFERING' }],
        categories: [
            { categorySlug: 'entertainment-apps-subscriptions', strength: '0.9000', evidenceSource: 'SYSTEM_TAXONOMY' },
            { categorySlug: 'entertainment-games', strength: '0.4500', evidenceSource: 'SYSTEM_TAXONOMY' },
        ],
    },
    {
        slug: 'investments-sip-wealth',
        name: 'Mutual Funds, SIP & Brokerages',
        keywords: ['GROWW', 'ZERODHA', 'KUVERA', 'INDMONEY', 'MUTUAL FUND', 'SIP PAYMENT'],
        merchants: [],
        categories: [
            { categorySlug: 'investments-mutual-funds', strength: '0.9200', evidenceSource: 'SYSTEM_TAXONOMY' },
            { categorySlug: 'investments-stocks-fd', strength: '0.5000', evidenceSource: 'SYSTEM_TAXONOMY' },
        ],
    },
    {
        slug: 'tolls-taxes-govt',
        name: 'Tolls, FASTag & Govt Taxes',
        keywords: ['FASTAG', 'NHAI TOLL', 'INCOME TAX', 'CHALLAN', 'E-TAX'],
        merchants: [],
        categories: [
            { categorySlug: 'taxes-tolls-challans', strength: '0.9000', evidenceSource: 'SYSTEM_TAXONOMY' },
            { categorySlug: 'taxes-income-gst', strength: '0.5500', evidenceSource: 'SYSTEM_TAXONOMY' },
        ],
    },
    {
        slug: 'business-saas',
        name: 'Business Software & Cloud Hosting',
        keywords: ['CLOUD HOSTING', 'AWS BILLING', 'GITHUB', 'SOFTWARE LICENSE', 'SAAS SUBSCRIPTION'],
        merchants: [],
        categories: [{ categorySlug: 'business-software', strength: '0.9300', evidenceSource: 'SYSTEM_TAXONOMY' }],
    },
];
