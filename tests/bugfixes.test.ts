import { describe, expect, test } from "vitest";
import { MockBuilder } from "../src/index";

describe("validator on a redefined field", () => {
  test("validates the final value, not the overridden one", () => {
    MockBuilder.definePreset("bugfix-user", { age: 10 });
    const builder = new MockBuilder()
      .preset("bugfix-user")
      .field("age", 30)
      .validator("age", (v) => ({ success: v >= 18, errorMsg: `too young: ${v}` }));

    expect(() => builder.build({ skipValidation: false })).not.toThrow();
  });

  test("a validator set before the override still applies to the new value", () => {
    const builder = new MockBuilder()
      .field("age")
      .number(30)
      .validator((v) => ({ success: v >= 18, errorMsg: `too young: ${v}` }))
      .field("age", 5);

    expect(() => builder.build({ skipValidation: false })).toThrow("too young: 5");
  });
});

describe("README: chaining .validator(fn) after a field value", () => {
  test("attaches to the field defined last", () => {
    const builder = new MockBuilder()
      .field("email")
      .string("user@example.com")
      .field("username")
      .string("abc")
      .validator((value) => ({ success: value.length >= 5, errorMsg: "Username must be at least 5 characters" }));

    expect(() => builder.build({ skipValidation: false })).toThrow("Username must be at least 5 characters");
  });

  test("throws when no field has been defined", () => {
    expect(() => new MockBuilder().validator(() => true)).toThrow("validator() must be called after defining a field");
  });
});

test("README: Field Validation example", () => {
  const builder = new MockBuilder()
    .field("id")
    .number(1)
    .validator((id) => id > 0)
    .field("name")
    .string("")
    .validator((name) => name.length > 0 || "name must not be empty");

  expect(() => builder.build({ skipValidation: false })).toThrow("Validation errors:\nname must not be empty");
});

describe("validator return shapes from the README", () => {
  test("true passes", () => {
    const builder = new MockBuilder().field("a", 1).validator("a", () => true as any);
    expect(() => builder.build({ skipValidation: false })).not.toThrow();
  });

  test("false fails with the default message", () => {
    const builder = new MockBuilder().field("a", 1).validator("a", () => false as any);
    expect(() => builder.build({ skipValidation: false })).toThrow('Validation failed for field "a"');
  });

  test("a string is the error message", () => {
    const builder = new MockBuilder().field("a", 1).validator("a", () => "a must be 2" as any);
    expect(() => builder.build({ skipValidation: false })).toThrow("a must be 2");
  });
});

describe("build options", () => {
  test("build() does not mutate the caller's options object", () => {
    const options = {};
    new MockBuilder().field("a", 1).build(options);
    expect(options).toEqual({});
  });
});

describe("deep copy", () => {
  class Point {
    constructor(
      public x: number,
      public y: number,
    ) {}
    norm() {
      return Math.hypot(this.x, this.y);
    }
  }

  test("keeps class instances intact", () => {
    const result = new MockBuilder().field("p", new Point(3, 4)).build();
    expect(result.p).toBeInstanceOf(Point);
    expect(result.p.norm()).toBe(5);
  });

  test("keeps typed arrays intact", () => {
    const result = new MockBuilder().field("bytes", new Uint8Array([1, 2, 3])).build();
    expect(result.bytes).toBeInstanceOf(Uint8Array);
  });

  test("handles circular references", () => {
    const node: any = { name: "root" };
    node.self = node;
    const result = new MockBuilder().field("node", node).build();
    expect(result.node).not.toBe(node);
    expect(result.node.self).toBe(result.node);
  });

  test("still copies plain objects and arrays", () => {
    const shared = { tags: ["a"], meta: { n: 1 } };
    const builder = new MockBuilder().field("data", shared);
    const first = builder.build();
    first.data.tags.push("b");
    first.data.meta.n = 2;
    expect(builder.build().data).toEqual({ tags: ["a"], meta: { n: 1 } });
  });
});

describe("repeat()", () => {
  test.each([-1, 1.5, NaN])("rejects %s", (n) => {
    expect(() => new MockBuilder().repeat(n)).toThrow(RangeError);
  });

  test("repeat(0) still builds an empty array", () => {
    expect(new MockBuilder().field("a", 1).repeat(0).build()).toEqual([]);
  });
});
