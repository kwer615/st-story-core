import test from 'node:test';
import assert from 'node:assert/strict';
import { splitList } from '../lib/inventory.js';
import { itemDetails } from '../lib/item-details.js';

const plain = (name, quantity = '', description = '') => ({
    name,
    quantity,
    description,
    contents: [],
});

test('数量只转换明确写出的数量与单位', () => {
    assert.deepEqual(itemDetails('两张图纸'), plain('图纸', '2 张'));
    assert.deepEqual(itemDetails('三枚铜币'), plain('铜币', '3 枚'));
    assert.deepEqual(itemDetails('精钢细齿锉×2'), plain('精钢细齿锉', '2'));
    assert.deepEqual(itemDetails('十二张符纸'), plain('符纸', '12 张'));
    assert.deepEqual(itemDetails('2 张图纸'), plain('图纸', '2 张'));
    assert.deepEqual(itemDetails('一把黄铜垫片'), plain('黄铜垫片', '1 把'));
});

test('未写数量或数词模糊时不猜成一件', () => {
    assert.deepEqual(itemDetails('图纸'), plain('图纸'));
    assert.deepEqual(itemDetails('若干张图纸'), plain('若干张图纸'));
    assert.deepEqual(itemDetails('几张图纸'), plain('几张图纸'));
    assert.deepEqual(itemDetails('两三张图纸'), plain('两三张图纸'));
    assert.deepEqual(itemDetails('一些铜币'), plain('一些铜币'));
    assert.deepEqual(itemDetails('十张左右'), plain('十张左右'));
    assert.deepEqual(itemDetails('三块半'), plain('三块半'));
});

test('保留等级、锻造、书名和型号里的数字', () => {
    assert.deepEqual(itemDetails('二锻精铁小样'), plain('二锻精铁小样'));
    assert.deepEqual(itemDetails('两块二锻精铁小样'), plain('二锻精铁小样', '2 块'));
    assert.deepEqual(itemDetails('三号钥匙'), plain('三号钥匙'));
    assert.deepEqual(itemDetails('二级魂导器'), plain('二级魂导器'));
    assert.deepEqual(itemDetails('《基础金属延展简表》'), plain('《基础金属延展简表》'));
});

test('尾括号作为说明，保留书名并支持组合数量', () => {
    assert.deepEqual(
        itemDetails('《基础金属延展简表》（缺了封皮的薄册子）'),
        plain('《基础金属延展简表》', '', '缺了封皮的薄册子'),
    );
    assert.deepEqual(itemDetails('两张图纸（卷边）'), plain('图纸', '2 张', '卷边'));
    assert.deepEqual(
        itemDetails('工具（旧（有缺角））'),
        plain('工具', '', '旧（有缺角）'),
    );
    assert.deepEqual(itemDetails('精钢细齿锉×2（备用）'), plain('精钢细齿锉', '2', '备用'));
});

test('容器内容使用 splitList 分组并递归解析，不摊平也不重复', () => {
    const details = itemDetails('铁皮饼干盒（内含小起子、细砂纸、一把黄铜垫片）');
    assert.deepEqual(details, {
        name: '铁皮饼干盒',
        quantity: '',
        description: '',
        contents: [
            plain('小起子'),
            plain('细砂纸'),
            plain('黄铜垫片', '1 把'),
        ],
    });

    const nested = itemDetails(
        '大箱（内含铁皮饼干盒（内含两张图纸、三枚铜币）、《手册》（缺了封皮）、精钢细齿锉×2）',
    );
    assert.equal(nested.contents.length, 3);
    assert.deepEqual(nested.contents[0], {
        name: '铁皮饼干盒',
        quantity: '',
        description: '',
        contents: [
            plain('图纸', '2 张'),
            plain('铜币', '3 枚'),
        ],
    });
    assert.deepEqual(nested.contents[1], plain('《手册》', '', '缺了封皮'));
    assert.deepEqual(nested.contents[2], plain('精钢细齿锉', '2'));
    assert.deepEqual(splitList('外盒（甲、乙）、图纸；铜币'), [
        '外盒（甲、乙）',
        '图纸',
        '铜币',
    ]);
});

test('数量写法冲突或重复时保留原核心文本', () => {
    assert.deepEqual(itemDetails('两张图纸×2'), plain('两张图纸×2'));
    assert.deepEqual(itemDetails('精钢细齿锉×2×3'), plain('精钢细齿锉×2×3'));
    assert.deepEqual(
        itemDetails('两张图纸×2（旧）'),
        plain('两张图纸×2', '', '旧'),
    );
});

test('空值返回稳定的空结构', () => {
    assert.deepEqual(itemDetails('  '), plain(''));
});
