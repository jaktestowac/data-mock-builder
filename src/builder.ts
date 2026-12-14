type ValueOrFactory<T> =
  | T
  | ((obj?: any, index?: number, options?: { deepCopy?: boolean; skipValidation?: boolean }) => T);

/**
 * Field validator. Return `{ success, errorMsg? }`, a boolean, or a string
 * (a string is treated as a failure with that message).
 */
type FieldValidator = (value: any, fieldName: string) => { success: boolean; errorMsg?: string } | boolean | string;

type BuildOptions = { deepCopy?: boolean; skipValidation?: boolean };

/** Returns an error message if the validator result is a failure, otherwise undefined. */
function validationError(result: ReturnType<FieldValidator>, name: string): string | undefined {
  const fallback = `Validation failed for field "${name}"`;
  if (typeof result === "string") return result || fallback;
  if (typeof result === "boolean") return result ? undefined : fallback;
  return result?.success ? undefined : result?.errorMsg || fallback;
}

/**
 * Deep-copies arrays and plain objects so builds don't share mutable state.
 * Everything else (class instances, Dates, Maps, typed arrays, functions...) is kept by reference.
 * Circular references are preserved in the copy.
 */
function deepClone<V>(value: V, seen = new WeakMap<object, unknown>()): V {
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return seen.get(value) as V;

  if (Array.isArray(value)) {
    const copy: unknown[] = [];
    seen.set(value, copy);
    value.forEach((item, i) => (copy[i] = deepClone(item, seen)));
    return copy as V;
  }

  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;

  const copy: Record<string, unknown> = Object.create(proto);
  seen.set(value, copy);
  for (const key of Object.keys(value)) {
    copy[key] = deepClone((value as Record<string, unknown>)[key], seen);
  }
  return copy as V;
}

interface FieldDefinition<T> {
  name: string;
  generator: (obj?: any, index?: number, options?: { deepCopy?: boolean; skipValidation?: boolean }) => T;
  validator?: FieldValidator;
}

type Presets = Record<string, Record<string, any>>;

/**
 * MockBuilder provides a fluent API to construct mock objects for testing purposes.
 *
 * Features:
 * - Define fields with static values or value factories (functions).
 * - Support for string, number, boolean, array, and incrementing number fields.
 * - Repeat object creation to generate arrays of mocks.
 * - Extend builder with templates or presets for reusable field sets.
 * - Define and use named presets for common mock structures.
 *
 * Example usage:
 * ```
 * const builder = new MockBuilder()
 *   .field("id").increment(1)
 *   .field("name").string("Alice")
 *   .repeat(2);
 * const result = builder.build();
 * // result: [{ id: 1, name: "Alice" }, { id: 2, name: "Alice" }]
 * ```
 */
export class MockBuilder {
  private fields: FieldDefinition<any>[] = [];
  private repeatCount = 1;
  private static presets: Presets = {};
  private deepCopyEnabled = true;
  private defaultSkipValidation: boolean = true;
  private currentFieldName: string | null = null; // Track the current field being defined

  /**
   * Creates a new MockBuilder instance.
   * @param options Optional. { deepCopy?: boolean; skipValidation?: boolean }
   */
  constructor(options?: { deepCopy?: boolean; skipValidation?: boolean }) {
    if (options && typeof options.deepCopy === "boolean") {
      this.deepCopyEnabled = options.deepCopy;
    }
    if (options && typeof options.skipValidation === "boolean") {
      this.defaultSkipValidation = options.skipValidation;
    }
  }

  /**
   * Enable or disable deep copy of field values in build().
   * By default, deep copy is enabled to prevent mutation between builds.
   * @param enabled true to enable deep copy, false to disable
   * @returns The builder instance for chaining.
   */
  deepCopy(enabled: boolean) {
    this.deepCopyEnabled = enabled;
    return this;
  }

  /**
   * Adds a field to the mock object.
   * Overloads:
   * - field(name: string): returns an object with type methods (string, number, etc.)
   * - field(name: string, value: any | (() => any)): adds the field directly and returns the builder instance.
   *
   * @param name The name of the field to add.
   * @param value (optional) The value or factory for the field.
   * @returns The builder instance or the type API.
   */
  field<T>(name: string): {
    string: (val?: ValueOrFactory<string>) => MockBuilder;
    number: (val?: ValueOrFactory<number>) => MockBuilder;
    boolean: (val?: ValueOrFactory<boolean>) => MockBuilder;
    array: <T = any>(val: ValueOrFactory<T[]>) => MockBuilder;
    object: <T = Record<string, any>>(val: ValueOrFactory<T>) => MockBuilder;
    /**
     * Sets an incrementing number for the field, starting from `start` and incrementing by `step`.
     * @param start The starting value for the increment (default: 1).
     * @param step The increment step (default: 1).
     * @returns The builder instance for chaining.
     */
    increment: (start?: number, step?: number) => MockBuilder;
    /**
     * Sets a field validator function that will be used to validate the field's value
     * during build.
     *
     * @param validator A function that validates the field value.
     *                  Should return an object with { success: boolean, errorMsg?: string }.
     * @returns The builder instance for chaining.
     */
    validator: (validator: FieldValidator) => MockBuilder;
  };
  field<T>(name: string, value: ValueOrFactory<T>): MockBuilder;
  field<T>(
    name: string,
    value?: ValueOrFactory<T>,
  ):
    | MockBuilder
    | {
        string: (val?: ValueOrFactory<string>) => MockBuilder;
        number: (val?: ValueOrFactory<number>) => MockBuilder;
        boolean: (val?: ValueOrFactory<boolean>) => MockBuilder;
        array: <T = any>(val: ValueOrFactory<T[]>) => MockBuilder;
        object: <T = Record<string, any>>(val: ValueOrFactory<T>) => MockBuilder;
        increment: (start?: number, step?: number) => MockBuilder;
        validator: (validator: FieldValidator) => MockBuilder;
      } {
    if (arguments.length === 2) {
      return this.addField(name, value as ValueOrFactory<T>);
    }

    this.currentFieldName = name; // Store the field name for validator association

    return {
      /**
       * Sets a string value or generator for the field.
       * If no value is provided, a random string is generated.
       *
       * @param val The string value or a factory function returning a string.
       * @returns The builder instance for chaining.
       */
      string: (val: ValueOrFactory<string> = () => Math.random().toString(36).slice(2, 6)) => this.addField(name, val),
      /**
       * Sets a number value or generator for the field.
       * If no value is provided, a random integer is generated.
       *
       * @param val The number value or a factory function returning a number.
       * @returns The builder instance for chaining.
       */
      number: (val: ValueOrFactory<number> = () => Math.floor(Math.random() * 1000)) => this.addField(name, val),
      /**
       * Sets a boolean value or generator for the field.
       * If no value is provided, a random boolean is generated.
       *
       * @param val The boolean value or a factory function returning a boolean.
       * @returns The builder instance for chaining.
       */
      boolean: (val: ValueOrFactory<boolean> = () => Math.random() > 0.5) => this.addField(name, val),
      /**
       * Sets an array value or generator for the field.
       *
       * @param val The array value or a factory function returning an array.
       * @returns The builder instance for chaining.
       */
      array: <T = any>(val: ValueOrFactory<T[]>) => this.addField(name, val),
      /**
       * Sets an object value or generator for the field.
       *
       * @param val The object value or a factory function returning an object.
       * @returns The builder instance for chaining.
       */
      object: <T = Record<string, any>>(val: ValueOrFactory<T>) => this.addField(name, val),
      /**
       * Sets an incrementing number for the field, starting from `start` and incrementing by `step`.
       * @param start The starting value for the increment (default: 1).
       * @param step The increment step (default: 1).
       * @returns The builder instance for chaining.
       */
      increment: (start = 1, step = 1) => {
        let counter = start;
        return this.addField(name, () => {
          const val = counter;
          counter += step;
          return val;
        });
      },
      validator: (validator: FieldValidator) => {
        if (!this.currentFieldName) {
          throw new Error("validator() must be called after defining a field");
        }
        return this.addValidator(this.currentFieldName, validator);
      },
    };
  }

  /**
   * Adds a validator to the last defined field.
   *
   * @param name The field name.
   * @param validator The validator function.
   * @returns The builder instance for chaining.
   * @private
   */
  private addValidator(name: string, validator: FieldValidator) {
    // Attach to the last definition: it is the one whose value ends up in the built object.
    const field = this.lastDefinition(name);
    if (!field) {
      throw new Error(`Cannot add validator: field '${name}' not found.`);
    }
    field.validator = validator;
    return this;
  }

  private lastDefinition(name: string): FieldDefinition<any> | undefined {
    for (let i = this.fields.length - 1; i >= 0; i--) {
      if (this.fields[i].name === name) return this.fields[i];
    }
    return undefined;
  }

  /**
   * Adds a field definition to the builder.
   *
   * @param name The field name.
   * @param val The value or value factory for the field.
   * @returns The builder instance for chaining.
   * @private
   */
  private addField<T>(name: string, val: ValueOrFactory<T>) {
    const generator =
      typeof val === "function"
        ? (obj?: any, index?: number, options?: { deepCopy?: boolean; skipValidation?: boolean }) =>
            (val as Function)(obj, index, options)
        : () => val;
    // A redefined field keeps the validator of its previous definition.
    const previous = this.lastDefinition(name);
    const validator = previous?.validator;
    if (previous) previous.validator = undefined;
    this.fields.push({ name, generator, validator });
    this.currentFieldName = name; // Update the current field name
    return this;
  }

  /**
   * Sets the number of objects to generate when build() is called.
   *
   * @param n The number of objects to build.
   * @returns The builder instance for chaining.
   *
   * Example:
   * ```
   * builder.repeat(5).build(); // returns an array of 5 objects
   * ```
   */
  repeat(n: number) {
    if (!Number.isInteger(n) || n < 0) {
      throw new RangeError(`repeat() expects an integer >= 0, got ${n}`);
    }
    this.repeatCount = n;
    return this;
  }

  /**
   * Extends the builder with fields from a template object.
   * Each key-value pair in the template becomes a field.
   *
   * @param template An object whose properties are added as fields.
   * @returns The builder instance for chaining.
   *
   * Example:
   * ```
   * builder.extend({ foo: "bar", count: 42 });
   * ```
   */
  extend(template: Record<string, any>) {
    Object.entries(template).forEach(([key, value]) => {
      this.addField(key, value);
    });
    return this;
  }

  /**
   * Defines a named preset template for reuse in multiple builders.
   *
   * Presets are global and can be used in any MockBuilder instance via the `preset` method.
   * A preset is simply a named object template that can be reused and extended.
   *
   * Example:
   * ```
   * // Define a preset named "user"
   * MockBuilder.definePreset("user", { name: "Alice", age: 30 });
   *
   * // Use the preset in a builder
   * const builder = new MockBuilder().preset("user");
   * const result = builder.build();
   * // result: { name: "Alice", age: 30 }
   *
   * // You can override fields after applying a preset
   * const builder2 = new MockBuilder().preset("user").field("age").number(40);
   * const result2 = builder2.build();
   * // result2: { name: "Alice", age: 40 }
   * ```
   *
   * @param name The name of the preset.
   * @param template The template object to associate with the preset.
   */
  static definePreset(name: string, template: Record<string, any>) {
    this.presets[name] = template;
  }

  /**
   * Applies a preset template by name to the builder.
   * Throws an error if the preset does not exist.
   *
   * @param name The name of the preset to apply.
   * @returns The builder instance for chaining.
   * @throws Error if the preset is not found.
   *
   * Example:
   * ```
   * builder.preset("user");
   * ```
   */
  preset(name: string) {
    const preset = MockBuilder.presets[name];
    if (!preset) throw new Error(`Preset "${name}" not found.`);
    return this.extend(preset);
  }

  /**
   * Sets a custom validator for a field.
   * The validator function should return an object with { success: boolean, errorMsg?: string }.
   *
   * @param fieldName The name of the field to validate.
   * @param validator The validator function.
   * @returns The builder instance for chaining.
   *
   * Example:
   * ```
   * builder
   *   .field("age").number(25)
   *   .validator("age", (value) => ({
   *     success: value >= 18,
   *     errorMsg: value >= 18 ? undefined : "Age must be at least 18"
   *   }))
   *   .field("email").string("user@example.com")
   *   .validator("email", (value) => ({
   *     success: /^.+@.+\..+$/.test(value),
   *     errorMsg: /^.+@.+\..+$/.test(value) ? undefined : "Invalid email format"
   *   }));
   * ```
   */
  validator(fieldName: string, validator: FieldValidator): this;
  /** Adds a validator to the field defined most recently. */
  validator(validator: FieldValidator): this;
  validator(fieldNameOrValidator: string | FieldValidator, validator?: FieldValidator) {
    if (typeof fieldNameOrValidator === "function") {
      if (!this.currentFieldName) {
        throw new Error("validator() must be called after defining a field");
      }
      return this.addValidator(this.currentFieldName, fieldNameOrValidator);
    }
    if (typeof validator !== "function") {
      throw new TypeError(`validator("${fieldNameOrValidator}", fn) expects a function as the second argument`);
    }
    return this.addValidator(fieldNameOrValidator, validator);
  }

  /**
   * Builds the mock object(s) according to the defined fields and repeat count.
   * If repeat() was not called or set to 1, returns a single object.
   * If repeat() was set to n > 1, returns an array of n objects.
   *
   * @param options Optional. Options object:
   *   - deepCopy: boolean (overrides the builder's deep copy setting for this build)
   *   - skipValidation: boolean (if true, skips field validation for required fields; default: true)
   * @returns The built object or array of objects, optionally cast to type T.
   *
   * Example:
   * ```
   * interface User { id: number; name: string }
   * const user = builder.build<User>();
   * const users = builder.repeat(2).build<User[]>();
   * ```
   */
  build<T extends object = any>(buildOptions: BuildOptions = {}): T {
    const useDeepCopy = typeof buildOptions.deepCopy === "boolean" ? buildOptions.deepCopy : this.deepCopyEnabled;
    const skipValidation =
      buildOptions.skipValidation === undefined ? this.defaultSkipValidation : buildOptions.skipValidation;

    // Resolved options passed to factories; the caller's object is left untouched.
    const options: BuildOptions = { ...buildOptions, deepCopy: useDeepCopy, skipValidation };

    const createOne = (index?: number) => {
      const obj: Record<string, any> = {};
      const validationErrors: string[] = [];

      for (const { name, generator, validator } of this.fields) {
        const val = generator(obj, index, options);
        obj[name] = useDeepCopy ? deepClone(val) : val;

        // Run field validator if present and validation is not skipped
        if (!skipValidation && validator) {
          const error = validationError(validator(obj[name], name), name);
          if (error !== undefined) {
            validationErrors.push(error);
          }
        }
      }

      // If validation errors occurred, throw an error with all messages
      if (validationErrors.length > 0 && !skipValidation) {
        throw new Error(`Validation errors:\n${validationErrors.join("\n")}`);
      }

      return obj;
    };

    if (this.repeatCount === 1) {
      return createOne() as T;
    }

    return Array.from({ length: this.repeatCount }, (_, index) => createOne(index)) as T;
  }
}
