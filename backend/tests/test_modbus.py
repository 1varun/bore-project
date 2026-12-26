import struct
import unittest

from src.modbus_client import (
    ModbusError,
    build_read_request,
    decode_register_values,
    words_for_data_type,
)


class ModbusClientTests(unittest.TestCase):
    def test_build_holding_register_request(self):
        request = build_read_request(1, 1, 3, 0, 2)
        self.assertEqual(request, bytes.fromhex("000100000006010300000002"))
        self.assertEqual(request[:2], b"\x00\x01")
        self.assertEqual(request[-5:], struct.pack(">BHH", 3, 0, 2))

    def test_register_types_decode_signed_and_float(self):
        self.assertEqual(decode_register_values([65535], "uint16"), 65535)
        self.assertEqual(decode_register_values([65535], "int16"), -1)
        self.assertEqual(decode_register_values([0, 2], "uint32"), 2)
        self.assertEqual(decode_register_values([0xFFFF, 0xFFFE], "int32"), -2)
        value = decode_register_values([0x4148, 0x0000], "float32")
        self.assertAlmostEqual(value, 12.5)
        swapped = decode_register_values([0x0000, 0x4148], "float32_swapped")
        self.assertAlmostEqual(swapped, 12.5)

    def test_word_counts(self):
        self.assertEqual(words_for_data_type("uint16"), 1)
        self.assertEqual(words_for_data_type("float32"), 2)
        self.assertEqual(words_for_data_type("float32_swapped"), 2)

    def test_unsupported_type_raises(self):
        with self.assertRaises(ModbusError):
            decode_register_values([1], "not-a-type")


if __name__ == "__main__":
    unittest.main()
