import unittest
from pathlib import Path

from src import assistant


class AssistantHelpersTests(unittest.TestCase):
    def test_doc_id_stable(self):
        self.assertEqual(assistant._doc_id('folder/manual.pdf'), assistant._doc_id('folder/manual.pdf'))
        self.assertEqual(len(assistant._doc_id('folder/manual.pdf')), 20)
        self.assertNotEqual(assistant._doc_id('a/x.pdf'), assistant._doc_id('b/x.pdf'))

    def test_parse_range(self):
        self.assertEqual(assistant.parse_range('bytes=0-99', 1000), (0, 99))
        self.assertEqual(assistant.parse_range('bytes=900-', 1000), (900, 999))
        self.assertEqual(assistant.parse_range('bytes=-100', 1000), (900, 999))
        self.assertEqual(assistant.parse_range('bytes=0-5000', 1000), (0, 999))
        with self.assertRaises(ValueError):
            assistant.parse_range('bytes=1000-1200', 1000)
        with self.assertRaises(ValueError):
            assistant.parse_range('bytes=100-50', 1000)

    def test_content_disposition_inline(self):
        value = assistant.content_disposition(Path('My Manual.pdf'))
        self.assertTrue(value.startswith('inline;'))
        self.assertIn('My%20Manual.pdf', value)


if __name__ == '__main__':
    unittest.main()
