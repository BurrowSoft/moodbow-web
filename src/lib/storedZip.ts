import { strToU8, zipSync } from "fflate";

// A zip written file by file: each one goes into a Blob, which the browser can keep outside its
// memory, before the next one is made. Nothing is compressed (JPEGs don't shrink). Byte for byte
// what zipSync writes for all the files at once: size and checksum stand in front of each file,
// not behind it as in a streamed zip, which not every program opens.

// The end of the directory (22 bytes), and where an entry of the directory says where its file starts.
const END = 22;
const STARTS_AT = 42;
// From here on a plain zip can't say it: the numbers in it would mean something else.
const TOO_MANY = 0xffff;
const TOO_BIG = 0xffffffff;

export class StoredZip {
  private files: Blob[] = [];
  private directory: Uint8Array<ArrayBuffer>[] = [];
  private size = 0;
  private directorySize = 0;

  add(name: string, content: Uint8Array | string) {
    const one = zipSync({ [name]: [typeof content === "string" ? strToU8(content) : content, { level: 0 }] });
    const end = one.length - END;
    const directoryAt = new DataView(one.buffer, one.byteOffset).getUint32(end + 16, true);
    const entry = one.slice(directoryAt, end);
    if (this.directory.length + 1 >= TOO_MANY || this.size + directoryAt + this.directorySize + entry.length >= TOO_BIG) throw new RangeError("too much for one zip");
    new DataView(entry.buffer).setUint32(STARTS_AT, this.size, true);
    this.files.push(new Blob([one.subarray(0, directoryAt)]));
    this.directory.push(entry);
    this.size += directoryAt;
    this.directorySize += entry.length;
  }

  blob(): Blob {
    const end = new DataView(new ArrayBuffer(END));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.directory.length, true);
    end.setUint16(10, this.directory.length, true);
    end.setUint32(12, this.directorySize, true);
    end.setUint32(16, this.size, true);
    return new Blob([...this.files, ...this.directory, end], { type: "application/zip" });
  }
}
