/** Keys and values that a server could take for something else. */
export const ODD_ENTRIES = Object.entries({
  "odd:a b": "x",
  "odd:東京": "Müller 東京 😀",
  "odd:*[?]\\": { list: [1, null, "2"] },
  "odd:%2F?#&": true,
  "odd:zero": 0,
  "odd:false": false,
  "odd:null": null,
  "odd:empty": "",
  "odd:digits": "123",
  "odd:json": '{"a":1}',
});
